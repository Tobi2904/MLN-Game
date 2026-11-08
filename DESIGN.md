# Thiết kế giao diện

Phong cách: **game di động hiện đại, phẳng và sáng**. Nền xanh cobalt có ô bàn cờ mờ, thẻ trắng bo tròn, nút bấm dày có gờ nổi, linh vật kiểu sticker viền đậm. Không dùng gradient tím–hồng, không dùng emoji làm icon.

## Màu (biến trong `public/css/style.css`, bản sao trong `Shared.C`)

| Vai trò | Biến | Mã |
|---|---|---|
| Nền chính, liên kết, khiên | `--blue` | `#3156f5` |
| Chữ, viền nhân vật | `--ink` | `#1b1d3a` |
| Nút chính, bong bóng câu hỏi, XP, hạng 1 | `--sun` | `#ffc93c` |
| Nguy hiểm: vòng bo, nút chém, máu | `--coral` | `#ff5a5f` |
| Đúng / thành công | `--mint` | `#2ed3a0` |
| Sàn đấu | `--floor` | `#eef1ff` (ô cờ `#e2e8ff`) |

Chữ trên nền xanh dùng trắng hoặc `--on-blue`; chữ trên vàng, đỏ san hô, xanh bạc hà dùng `--ink` (đủ tương phản 4.5:1).

## Chữ

- Tiêu đề, con số lớn: **Dela Gothic One** (tự lưu ở `public/fonts`, có tiếng Việt)
- Nội dung, nút: **Be Vietnam Pro** 400–800
- Số liệu (đồng hồ, XP, hạng) dùng `font-variant-numeric: tabular-nums`

## Thành phần

- Nút: bo 16px, gờ dưới cùng tông đậm hơn (`0 5px 0`), bấm thì lún 3px
- Thẻ: trắng, bo 22px, bóng đổ mềm có độ lệch (`--shadow`)
- Icon: bộ SVG riêng `public/img/icons.svg`, nét 2.2, đầu tròn, dùng `currentColor`
- Linh vật: `public/js/sprites.js`, khung 120×120, viền `#1b1d3a` dày 4.5, khăn quàng mang màu người chơi

## Chuyển động

Một khoảnh khắc chính: **màn chiến thắng**. Hồi trống 0.9 giây, tiêu đề "Chiến thắng!" đập xuống (scale 3.2 → 1, ease-out mũ), tia sáng xoay sau người thắng, pháo giấy, rồi bục vinh quang hiện lần lượt hạng 3 → 2 → 1. Các chuyển động khác chỉ là phản hồi nhỏ (nút lún, thẻ trượt lên). Tôn trọng `prefers-reduced-motion`.
