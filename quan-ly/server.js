// Trang quản lý khách mời, chỉ chạy trên máy này (127.0.0.1).
// Danh sách thật nằm ở quan-ly/danh-sach-khach.json và không bao giờ được đưa lên GitHub.
// Khi bấm "Đăng lên mạng", chỉ data/khach.json (tên đã mã hoá theo ID) được commit và push.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const GOC = path.join(__dirname, '..');
const CONG = Number(process.env.PORT) || 4545;
const LINK_THIEP = 'https://dat-pi.github.io/thiep-cuoi-dat-hang/';
// Hai bên có thiệp và danh sách khách riêng
const LINK_BEN = { gai: LINK_THIEP, trai: LINK_THIEP + 'nha-trai/' };
// Khách thêm trước khi tách hai bên đều là khách nhà gái
const benCua = (k) => (k.ben === 'trai' ? 'trai' : 'gai');
const KHO = path.join(__dirname, 'danh-sach-khach.json');
const FILE_DANG = path.join(GOC, 'data', 'khach.json');
const CHU_ID = 'abcdefghjkmnpqrstuvwxyz23456789'; // bỏ các ký tự dễ nhìn nhầm
const HOST_HOP_LE = [`127.0.0.1:${CONG}`, `localhost:${CONG}`];

function docKho() {
  let noiDung;
  try {
    noiDung = fs.readFileSync(KHO, 'utf8');
  } catch (loi) {
    if (loi.code === 'ENOENT') return { khach: [], banDaDang: banDang([]) };
    throw loi;
  }
  return JSON.parse(noiDung); // file hỏng thì báo lỗi, không ghi đè mất danh sách
}

function ghiKho(kho) {
  fs.writeFileSync(KHO + '.tmp', JSON.stringify(kho, null, 2), 'utf8');
  fs.renameSync(KHO + '.tmp', KHO);
}

function taoId(daCo) {
  let id;
  do {
    id = Array.from({ length: 14 }, () => CHU_ID[crypto.randomInt(CHU_ID.length)]).join('');
  } while (daCo.has(id));
  return id;
}

function chuanTen(ten) {
  return String(ten || '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 60);
}

const sha = (chuoi) => crypto.createHash('sha256').update(chuoi, 'utf8').digest();

// Mỗi khách: mục = băm của ID, nội dung = tên mã hoá AES-GCM bằng khoá suy ra từ ID.
function maHoa(id, ten) {
  const khoa = sha('khoa:' + id);
  const iv = crypto.createHmac('sha256', khoa).update(ten, 'utf8').digest().subarray(0, 12);
  const may = crypto.createCipheriv('aes-256-gcm', khoa, iv);
  const ma = Buffer.concat([may.update(ten, 'utf8'), may.final()]);
  return [sha('muc:' + id).toString('hex').slice(0, 32), Buffer.concat([iv, ma, may.getAuthTag()]).toString('base64')];
}

function banDang(khach) {
  const muc = khach.map((k) => maHoa(k.id, k.ten)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return JSON.stringify({ v: 1, khach: Object.fromEntries(muc) }, null, 1) + '\n';
}

function trangThai(kho) {
  return {
    canDang: banDang(kho.khach) !== kho.banDaDang,
    thiep: LINK_BEN,
    khach: kho.khach.map((k) => ({
      id: k.id,
      ten: k.ten,
      ben: benCua(k),
      daGui: !!k.daGui,
      daDang: k.tenDaDang === k.ten,
      link: `${LINK_BEN[benCua(k)]}#/khach/${k.id}`,
    })),
  };
}

function git(...thamSo) {
  return new Promise((xong, hong) => {
    execFile('git', thamSo, { cwd: GOC, timeout: 90000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (loi, ra, raLoi) => (loi ? hong(Object.assign(loi, { chiTiet: (raLoi || ra || loi.message).trim() })) : xong(ra)));
  });
}

let dangDang = false;

async function dangLenMang() {
  if (dangDang) throw Object.assign(new Error('Đang đăng, chờ một chút.'), { ma: 409 });
  dangDang = true;
  try {
    const anhChup = docKho().khach.map((k) => ({ id: k.id, ten: k.ten }));
    const noiDung = banDang(anhChup);
    fs.mkdirSync(path.dirname(FILE_DANG), { recursive: true });
    fs.writeFileSync(FILE_DANG, noiDung, 'utf8');
    await git('add', '--', 'data/khach.json');
    const coDoi = await git('diff', '--cached', '--quiet', '--', 'data/khach.json').then(() => false, (loi) => {
      if (loi.code === 1) return true;
      throw loi;
    });
    if (coDoi) await git('commit', '-m', 'Cập nhật danh sách khách', '--', 'data/khach.json');
    await git('push', 'origin', 'HEAD');

    // Đọc lại: trong lúc đẩy lên, bảng có thể đã được sửa tiếp
    const kho = docKho();
    const daDang = new Map(anhChup.map((k) => [k.id, k.ten]));
    kho.khach.forEach((k) => { if (daDang.has(k.id)) k.tenDaDang = daDang.get(k.id); });
    kho.banDaDang = noiDung;
    ghiKho(kho);
    return trangThai(kho);
  } finally {
    dangDang = false;
  }
}

function traLoi(res, ma, than, loai = 'application/json; charset=utf-8') {
  res.writeHead(ma, { 'Content-Type': loai, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(Buffer.isBuffer(than) || typeof than === 'string' ? than : JSON.stringify(than));
}

function docThan(req) {
  return new Promise((xong, hong) => {
    const manh = [];
    let dai = 0;
    req.on('data', (m) => {
      dai += m.length;
      if (dai > 100000) { hong(Object.assign(new Error('Danh sách quá dài, hãy chia nhỏ.'), { ma: 413 })); req.destroy(); return; }
      manh.push(m);
    });
    req.on('end', () => {
      try { xong(JSON.parse(Buffer.concat(manh).toString('utf8') || '{}')); }
      catch { hong(Object.assign(new Error('Dữ liệu gửi lên không hợp lệ.'), { ma: 400 })); }
    });
    req.on('error', hong);
  });
}

const FILE_THIEP = {
  '/thiep/': ['index.html', 'text/html; charset=utf-8'],
  '/thiep/assets/trang-1.png': ['assets/trang-1.png', 'image/png'],
  '/thiep/assets/trang-2.png': ['assets/trang-2.png', 'image/png'],
  '/thiep/nha-trai/': ['nha-trai/index.html', 'text/html; charset=utf-8'],
  '/thiep/assets/nha-trai-1.png': ['assets/nha-trai-1.png', 'image/png'],
  '/thiep/assets/nha-trai-2.png': ['assets/nha-trai-2.png', 'image/png'],
  '/thiep/thiep.css': ['thiep.css', 'text/css; charset=utf-8'],
  '/thiep/thiep.js': ['thiep.js', 'text/javascript; charset=utf-8'],
};

async function xuLy(req, res) {
  // Chặn trang web khác trong trình duyệt gọi vào server này
  if (!HOST_HOP_LE.includes(req.headers.host)) return traLoi(res, 403, { loi: 'Sai địa chỉ truy cập.' });
  const duong = new URL(req.url, 'http://localhost').pathname;

  if (req.method === 'GET') {
    if (duong === '/') { res.writeHead(302, { Location: '/khach' }); return res.end(); }
    if (duong === '/khach') return traLoi(res, 200, fs.readFileSync(path.join(__dirname, 'bang.html')), 'text/html; charset=utf-8');
    if (duong === '/api/khach') return traLoi(res, 200, trangThai(docKho()));
    // Xem thử thiệp trên máy, kể cả khách chưa đăng
    if (duong === '/thiep/data/khach.json') return traLoi(res, 200, banDang(docKho().khach));
    if (Object.hasOwn(FILE_THIEP, duong)) {
      const [file, loai] = FILE_THIEP[duong];
      return traLoi(res, 200, fs.readFileSync(path.join(GOC, file)), loai);
    }
    return traLoi(res, 404, { loi: 'Không có trang này.' });
  }

  const nguon = req.headers.origin;
  if ((nguon && !HOST_HOP_LE.includes(nguon.replace(/^http:\/\//, ''))) ||
      !String(req.headers['content-type']).startsWith('application/json')) {
    return traLoi(res, 403, { loi: 'Yêu cầu bị từ chối.' });
  }
  const than = await docThan(req);

  if (req.method === 'POST' && duong === '/api/dang') return traLoi(res, 200, await dangLenMang());

  const kho = docKho();
  if (req.method === 'POST' && duong === '/api/khach') {
    const ten = (Array.isArray(than.ten) ? than.ten : []).map(chuanTen).filter(Boolean);
    if (!ten.length) return traLoi(res, 400, { loi: 'Chưa có tên khách nào.' });
    const daCo = new Set(kho.khach.map((k) => k.id));
    ten.forEach((t) => {
      const id = taoId(daCo);
      daCo.add(id);
      kho.khach.push({ id, ten: t, ben: benCua(than), daGui: false });
    });
    ghiKho(kho);
    return traLoi(res, 200, trangThai(kho));
  }

  const muc = duong.match(/^\/api\/khach\/([a-z0-9]+)$/);
  const viTri = muc ? kho.khach.findIndex((k) => k.id === muc[1]) : -1;
  if (viTri < 0) return traLoi(res, 404, { loi: 'Không tìm thấy khách này.' });

  if (req.method === 'PATCH') {
    if ('ten' in than) {
      const t = chuanTen(than.ten);
      if (!t) return traLoi(res, 400, { loi: 'Tên khách không được để trống.' });
      kho.khach[viTri].ten = t;
    }
    if ('daGui' in than) kho.khach[viTri].daGui = !!than.daGui;
  } else if (req.method === 'DELETE') {
    kho.khach.splice(viTri, 1);
  } else {
    return traLoi(res, 405, { loi: 'Không hỗ trợ.' });
  }
  ghiKho(kho);
  return traLoi(res, 200, trangThai(kho));
}

const server = http.createServer((req, res) => {
  xuLy(req, res).catch((loi) => {
    console.error(loi.chiTiet || loi);
    if (!res.headersSent) traLoi(res, loi.ma || 500, { loi: loi.chiTiet || loi.message });
  });
});

function moTrinhDuyet() {
  if (process.env.NO_OPEN || process.platform !== 'win32') return;
  execFile('cmd', ['/c', 'start', '', `http://localhost:${CONG}/khach`]);
}

server.on('error', (loi) => {
  if (loi.code === 'EADDRINUSE') {
    console.log(`Trang quản lý đang chạy sẵn ở http://localhost:${CONG}/khach`);
    moTrinhDuyet();
    return;
  }
  throw loi;
});

server.listen(CONG, '127.0.0.1', () => {
  console.log(`Trang quản lý khách: http://localhost:${CONG}/khach`);
  console.log('Giữ cửa sổ này mở trong lúc dùng. Đóng cửa sổ để tắt.');
  moTrinhDuyet();
});
