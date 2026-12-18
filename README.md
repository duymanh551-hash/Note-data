# Personal Hub – đợt 1 (lõi, chạy offline)

PWA ghi chú + quản lý việc cho 1 người. Dữ liệu nằm trong IndexedDB của trình duyệt, không server, 0đ vận hành.

## Có gì trong đợt 1
- Ghi nhanh (nút ＋, phím Alt+N, shortcut "Ghi nhanh" khi giữ icon app, Share văn bản/link từ app khác trên Android).
- Notes: tiêu đề, Markdown đơn giản (đậm, nghiêng, list, checklist bấm được), tag, ghim, Project. Tự lưu sau 0,5 giây, nháp ghi ngay vào localStorage để tắt app đột ngột không mất chữ.
- Tạo Task từ ghi chú (bôi đen một đoạn hoặc cả ghi chú), tự liên kết hai chiều.
- Tasks: 6 trạng thái, ưu tiên, ngày bắt đầu/hạn, %, checklist, người phụ trách (chữ tự do), Project. Vuốt phải = hoàn thành, vuốt trái = đổi trạng thái.
- Progress Log: mỗi lần đổi trạng thái/% hoặc "Cập nhật tiến độ" thêm 1 dòng; không sửa, không xoá.
- Projects: % hoàn thành = việc COMPLETED / tổng việc (không tính CANCELLED).
- Liên kết Note ↔ Task ↔ Project hai chiều.
- Tìm kiếm toàn bộ, không cần dấu ("hop dong" ra "hợp đồng"), gồm cả Progress Log.
- Lưu trữ, Thùng rác (không tự dọn; xoá vĩnh viễn phải xác nhận).
- Xuất/nhập JSON (nhập là gộp, bản mới hơn thắng, không xoá gì).
- Sáng/tối theo máy, bố cục 2 cột trên màn hình rộng (Windows).

## Chưa có (đợt sau)
Đồng bộ Google Drive/Sheets (đợt 2), ảnh đính kèm và Share ảnh (đợt 2), Scan/OCR/Gemini (đợt 3), nhắc việc khi app đóng.

## Chạy thử trên máy
Cần chạy qua http (không mở trực tiếp file index.html):
```
python -m http.server 8000
```
rồi mở http://localhost:8000

## Đưa lên GitHub Pages
1. Tạo repo, đẩy toàn bộ thư mục này lên nhánh main.
2. Settings → Pages → Deploy from a branch → main / (root).
3. Mở https://<tên-tài-khoản>.github.io/<tên-repo>/ trên Chrome Android → menu ⋮ → Thêm vào màn hình chính / Cài đặt ứng dụng.
Mỗi lần sửa code: tăng VERSION trong sw.js để máy nhận bản mới.

## Kỹ thuật
- HTML/CSS/JavaScript thuần (ES modules), không thư viện ngoài, không bước build → không có rủi ro chuỗi cung ứng npm, ai cũng sửa được.
- CSP chặn mọi script/kết nối ra ngoài; nội dung người dùng chỉ hiển thị bằng textContent (không innerHTML).
- Xoá vĩnh viễn để lại "tombstone" để bản sao lưu cũ không làm bản ghi sống lại (chuẩn bị cho đồng bộ đợt 2).
