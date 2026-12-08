// Dùng chung cho thiệp nhà gái (index.html) và nhà trai (nha-trai/index.html).
// Danh sách khách tính theo vị trí file này, nên trang ở thư mục con vẫn đọc đúng.
var FILE_KHACH = new URL('data/khach.json', document.currentScript.src).href;

// Nút mũi tên: bấm để cuộn xuống, tự ẩn khi đã thấy trang thứ hai
(function () {
  var nut = document.getElementById('xem-tiep');
  var trangMoi = document.getElementById('man-moi');

  function capNhat() {
    nut.classList.toggle('an', trangMoi.getBoundingClientRect().top < window.innerHeight * 0.5);
  }

  nut.addEventListener('click', function () {
    trangMoi.scrollIntoView({ behavior: 'smooth' });
  });
  window.addEventListener('scroll', capNhat, { passive: true });
  window.addEventListener('resize', capNhat);
  capNhat();
})();

// Router tên khách:
//   #/khach/<id>        link riêng theo ID, tạo từ bảng quản lý khách
//   ?khach=Anh+Nam      kiểu link cũ, vẫn dùng được
(function () {
  var o = document.getElementById('ten-khach');
  var luot = 0;

  // Cỡ chữ theo bề rộng thiệp, tên dài thì thu nhỏ cho vừa một dòng
  function canChu() {
    if (!o.textContent) return;
    var rong = o.parentElement.clientWidth;
    var co = rong * 0.046;
    o.style.fontSize = co + 'px';
    while (o.scrollWidth > o.clientWidth && co > rong * 0.024) {
      co -= 0.5;
      o.style.fontSize = co + 'px';
    }
  }

  function hienTen(ten) {
    ten = (ten || '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, 60);
    o.textContent = ten;
    if (!ten) return;
    canChu();
    if (document.fonts) document.fonts.load('20px Tinos', ten).then(canChu, canChu);
  }

  function bam(chuoi) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(chuoi));
  }

  // data/khach.json chỉ chứa tên đã mã hoá, phải có ID trong link mới đọc được
  async function tenTheoId(id) {
    var hai = await Promise.all([bam('muc:' + id), bam('khoa:' + id)]);
    var muc = Array.from(new Uint8Array(hai[0]), function (b) {
      return b.toString(16).padStart(2, '0');
    }).join('').slice(0, 32);
    var res = await fetch(FILE_KHACH + '?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error('Không tải được danh sách khách: ' + res.status);
    var goi = (await res.json()).khach[muc];
    if (!goi) return '';
    var b = Uint8Array.from(atob(goi), function (c) { return c.charCodeAt(0); });
    var khoa = await crypto.subtle.importKey('raw', hai[1], 'AES-GCM', false, ['decrypt']);
    var ro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, khoa, b.slice(12));
    return new TextDecoder().decode(ro);
  }

  async function dinhTuyen() {
    var lanNay = ++luot;
    var duong = location.hash.match(/^#\/khach\/([a-z0-9]+)\/?$/i);
    var ten = new URLSearchParams(location.search).get('khach');
    if (duong) {
      ten = '';
      try { ten = await tenTheoId(duong[1].toLowerCase()); }
      catch (loi) { console.error(loi); }
    }
    if (lanNay === luot) hienTen(ten);
  }

  window.addEventListener('resize', canChu);
  window.addEventListener('hashchange', dinhTuyen);
  dinhTuyen();
})();
