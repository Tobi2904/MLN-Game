# Đấu Trường Triết Học

Game đấu trường realtime chơi bằng điện thoại: **quét QR → nhập tên, chọn linh vật → vào trận**.
Chạm bong bóng vàng **?** để trả lời câu hỏi triết học. Trả lời đúng thì lên cấp, **kiếm dài ra**, rồi chém đối thủ và sống sót trong **vòng bo** thu nhỏ dần. Người trụ lại cuối cùng (hoặc nhiều XP nhất khi hết giờ) là nhà vô địch, được ăn mừng bằng màn chiến thắng (pháo giấy, nhạc kèn) trước khi hiện bục vinh quang.

- Server: Node.js + Socket.IO (server quyết định mọi thứ, chống gian lận)
- Client: HTML5 Canvas, không cần cài app
- 8 linh vật vẽ bằng SVG (`public/js/sprites.js`): Cú Minerva, Mèo Biện Chứng, Gà Duy Vật, Heo Thực Tiễn, Trâu Lao Động, Hổ Mâu Thuẫn, Thỏ Nhận Thức, Ếch Đáy Giếng. Khăn quàng mang màu riêng của từng người
- Âm thanh tổng hợp bằng Web Audio (`public/js/sfx.js`), không cần file mp3: hiệu ứng trên điện thoại, nhạc nền + kèn chiến thắng trên máy chiếu. Có nút tắt/bật âm thanh và nhạc
- Font Dela Gothic One + Be Vietnam Pro tự lưu trong `public/fonts` (không phụ thuộc Google Fonts)
- Đã test tải: 45 người chơi giả lập → mỗi tick server ~1,4ms / 50ms, RAM ~56MB

## Luật chơi

| | |
|---|---|
| Di chuyển | Đặt ngón tay ở bất kỳ đâu trên màn hình rồi kéo (máy tính: WASD / phím mũi tên) |
| Chém | Nút đỏ góc phải (máy tính: Space). Hồi chiêu 0,7 giây |
| Câu hỏi | Chạm bong bóng vàng → 12 giây trả lời. Lúc đang trả lời **được khiên bảo vệ** nhưng đứng yên; đóng câu hỏi xong còn **bất tử thêm 3 giây** để chạy (chém người khác thì mất khiên) |
| Đúng | +40 XP, đúng liên tiếp thưởng thêm (tối đa +30). Lên cấp → kiếm dài hơn, người to hơn |
| Sai | Không mất gì, nhưng 3 giây không nhặt được câu hỏi + hiện đáp án đúng & giải thích |
| Hạ gục | Chém trúng là hạ gục ngay. Hút 40% XP của đối thủ (tối thiểu 20, bằng nửa một câu đúng) |
| Hồi sinh | Chỉ trong **20% đầu trận** (3 phút đầu của trận 15 phút): chờ 3 giây, giữ lại 50% XP, xuất hiện chỗ xa người khác nhất và bất tử 3 giây. Sau mốc đó chết là bị loại, chuyển sang xem trận |
| Vòng bo | Đứng yên 3 phút → thu nhỏ 3 đợt. Ở ngoài bo bị mất máu, càng về cuối mất càng nhanh |
| Kết thúc | Còn 1 người, hết giờ, hoặc quản trò bấm **Kết thúc trận** → 6 giây ăn mừng người thắng → bục vinh quang. Bấm **Kết thúc trận** lần nữa trong lúc ăn mừng để bỏ qua |

## 1. Chạy thử trên máy tính

```bash
cd philo-arena
npm install
npm start
```

- Máy chiếu: <http://localhost:3000/host?key=triethoc>
- Người chơi: <http://localhost:3000>
- Muốn dùng điện thoại thật cùng Wi-Fi: mở màn hình host bằng **IP LAN** mà server in ra (ví dụ `http://192.168.1.5:3000/host?key=triethoc`), khi đó mã QR sẽ trỏ đúng địa chỉ cho điện thoại.

## 2. Thay bộ câu hỏi

Sửa file `data/questions.json`:

```json
[
  {
    "q": "Nội dung câu hỏi (ngắn gọn, vì đọc trên điện thoại)",
    "options": ["Đáp án A", "Đáp án B", "Đáp án C", "Đáp án D"],
    "answer": "A",
    "explain": "(không bắt buộc) Giải thích ngắn, hiện sau khi trả lời"
  }
]
```

- `answer`: chữ cái của đáp án đúng **theo thứ tự trong file** (A/B/C/D). Khi chơi, thứ tự đáp án được **xáo trộn ngẫu nhiên**.
- Câu có đáp án kiểu "Cả A và B" → thêm `"shuffle": false` để không bị xáo.
- 2–4 đáp án mỗi câu. Nên có **≥ 30 câu** để ít bị lặp.
- Sửa xong bấm **"↻ Tải lại câu hỏi"** trên màn hình host (không cần khởi động lại server). Nếu file có lỗi, màn hình host sẽ báo câu nào sai.

## 3. Deploy lên VPS Ubuntu

**Bước 1 — Đưa code lên VPS** (chạy trên máy Windows, trong thư mục `D:\STUDY\MLN`):

```powershell
tar -czf philo-arena.tgz --exclude=node_modules --exclude=.env philo-arena
scp philo-arena.tgz root@IP_VPS:~/
```

**Bước 2 — Cài & chạy** (SSH vào VPS):

```bash
tar -xzf philo-arena.tgz && cd philo-arena
bash deploy/setup.sh
```

Script sẽ tự cài Node.js 24 + PM2, tạo file `.env` (mã host ngẫu nhiên, link QR theo IP của VPS), mở cổng trên `ufw`, chạy server nền và tự bật lại khi VPS khởi động lại. Cuối cùng nó in ra link người chơi & link máy chiếu.

**Bước 3 — Mở cổng 3000** trong trang quản lý VPS (Firewall / Security Group) nếu nhà cung cấp có tường lửa riêng.

**Cập nhật code về sau:** upload lại file `.tgz`, giải nén đè, chạy lại `bash deploy/setup.sh` (file `.env` được giữ nguyên).

Lệnh hữu ích: `pm2 logs philo-arena` (xem log) · `pm2 restart philo-arena` · `pm2 status`

### (Tuỳ chọn) Tên miền + HTTPS
1. Trỏ bản ghi **A** của tên miền (Host `@`) về IP của VPS. Nếu dùng Namecheap thì xoá các bản ghi mặc định *URL Redirect* / *CNAME parkingpage*.
2. Mở cổng TCP **80** và **443** trong Security List / Firewall của VPS.
3. Trên VPS: `bash deploy/https-setup.sh tenmien.com`

Script sẽ cài [Caddy](https://caddyserver.com) (tự xin & gia hạn chứng chỉ Let's Encrypt), mở cổng 80/443 trên iptables/ufw, chuyển tiếp về game ở cổng 3000, đặt `PUBLIC_URL=https://tenmien.com` trong `.env` rồi khởi động lại game. HTTPS giúp điện thoại giữ màn hình sáng khi chơi.

## 3b. CI/CD tự động (GitHub Actions)

Mỗi lần `git push` lên nhánh `main`, workflow `.github/workflows/ci-cd.yml` sẽ:

1. **Kiểm tra** (`npm test`): file câu hỏi hợp lệ, JS không lỗi cú pháp, server khởi động, 20 người chơi giả vào trận → nhặt & trả lời câu hỏi → kết thúc có bảng xếp hạng. Lỗi ở đâu là **dừng, không deploy**.
2. **Deploy**: rsync code lên `~/philo-arena` trên VPS qua SSH (giữ nguyên `.env` và `node_modules`) → chạy `deploy/remote-deploy.sh`: chỉ `npm ci` khi thư viện đổi, `pm2 restart`, kiểm tra `/health`. Lần deploy đầu tiên tự chạy `setup.sh` để cài Node, PM2.
3. **An toàn khi đang thuyết trình**: nếu server đang có trận, deploy **tự huỷ** để không cắt ngang. Muốn ép deploy: tab Actions → CI/CD → *Run workflow* → tích `force`.

Secrets cần có (Settings → Secrets and variables → Actions):

| Secret | Giá trị |
|---|---|
| `VPS_HOST` | IP public của VPS |
| `VPS_USER` | `ubuntu` (Oracle Cloud) |
| `VPS_SSH_KEY` | Nội dung file private key dành riêng cho deploy (`~/.ssh/philo_arena_deploy`) |

Public key tương ứng phải nằm trong `~/.ssh/authorized_keys` của user trên VPS. Kiểm tra phiên bản đang chạy: `http://IP_VPS:3000/health` → trường `version` là mã commit.

**Sửa câu hỏi sau này:** sửa `data/questions.json` → commit → push → khoảng 1–2 phút sau VPS tự cập nhật (CI sẽ báo lỗi nếu file sai định dạng).

## 4. Test tải bằng bot (nên làm trước buổi thuyết trình)

```bash
# 45 bot vào phòng chờ (để xem màn hình host đông người)
npm run bots -- http://IP_VPS:3000 45
# 45 bot + tự bắt đầu trận 3 phút
npm run bots -- http://IP_VPS:3000 45 --start=MA_HOST --minutes=3
```

Script in ra số snapshot mỗi giây mỗi bot (mục tiêu ~20) và thời gian tick của server. Bot trả lời ngẫu nhiên và chém lung tung, nên nếu bot chạy mượt thì 40 người thật sẽ thoải mái. Bấm `Ctrl+C` để dừng bot.

## 5. Checklist ngày thuyết trình

- [ ] Trước 1 ngày: tổng duyệt với 5–10 điện thoại thật, chơi trọn 1 trận ngắn (3 phút).
- [ ] Trước 15 phút: mở `…/host?key=…` trên laptop nối máy chiếu, bấm **F** để toàn màn hình.
- [ ] Kiểm tra dòng "Đã nạp N câu hỏi" ở màn hình host.
- [ ] Bật loa laptop/máy chiếu: nhạc nền và kèn chiến thắng phát ở máy chiếu (nút loa và nốt nhạc trong màn hình host để tắt/bật). Trình duyệt chỉ cho phát tiếng sau khi bạn đã bấm vào trang ít nhất một lần.
- [ ] Nếu Wi-Fi trường yếu, nhắc mọi người **dùng 4G**.
- [ ] Đợi số người chơi đủ rồi chọn **15 phút** → **Bắt đầu**. Người vào muộn vẫn kịp trong 3 phút đầu (QR nhỏ vẫn hiện ở góc).
- [ ] Hết trận: màn hình hiện bục vinh danh + 3 danh hiệu (Chiến binh, Nhà hiền triết, Chính xác nhất). Bấm **Mở ván mới** nếu muốn chơi lại.

## 6. Tinh chỉnh

Các thông số hay chỉnh nằm ngay trên **trang quản trò**: ở phòng chờ bấm **Cài đặt trận**, kéo thanh trượt rồi bấm **Lưu cài đặt**. Bên phải có hình xem trước tầm chém ở cấp 1 / 5 / 10. Cài đặt áp dụng từ ván tiếp theo, được lưu vào `data/settings.json` trên VPS nên khởi động lại hay deploy lại vẫn giữ; bấm **Khôi phục mặc định** để về như cũ. Chỉ đổi được khi đang ở phòng chờ.

| Mục | Mặc định | Ý nghĩa |
|---|---|---|
| Kích thước bản đồ | 2400 | 1200–4000. Vòng bo tự co giãn theo. Lớp ít người thì giảm xuống 1800–2000 cho đông vui |
| Mật độ câu hỏi | ×1 | 0,3–3. ×1,5 = nhiều bong bóng hơn 50% |
| Độ dài kiếm lúc đầu | 28 | 10–80 (bản cũ là 42) |
| Kiếm dài thêm mỗi cấp | +13 | 0–30. Càng lớn thì trả lời câu hỏi càng lợi |
| XP tối thiểu khi hạ gục | 20 | Câu đúng được 40 (bản cũ là 40) |
| Bất tử sau khi trả lời | 3 giây | 0–10 (bản cũ là 0,8). Chém người khác thì mất khiên |
| Bất tử lúc mới vào / hồi sinh | 3 giây | 0–10 |
| Được hồi sinh trong | 20% đầu trận | 0% = không hồi sinh |
| Chờ hồi sinh / giữ lại XP | 3 giây / 50% | |
| Màn ăn mừng người thắng | 6 giây | 0 = bỏ qua |

Các con số khác (tốc độ, XP mỗi câu, thời gian trả lời, lịch thu bo, sát thương bo…) nằm trong `server/config.js`, có chú thích.

Giao diện: màu và kiểu chữ nằm ở đầu `public/css/style.css` (biến `--blue`, `--sun`, `--coral`…); muốn thêm linh vật thì thêm một mục vào `SKINS` trong `public/js/sprites.js` và tăng `SKIN_COUNT` trong `server/game.js`.

## Xử lý sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| Điện thoại quét QR không vào được | Kiểm tra cổng 3000 đã mở ở Firewall của VPS; thử mở link trên 4G |
| QR trỏ sai địa chỉ | Sửa `PUBLIC_URL` trong `.env` rồi `pm2 restart philo-arena` |
| Ai đó bị văng ra | Mở lại trang là tự vào lại đúng nhân vật cũ (nhận diện theo trình duyệt) |
| Điện thoại không có tiếng | iPhone gạt nút im lặng sẽ tắt tiếng web; kiểm tra nút loa ở góc trái màn hình chơi |
| Quên mã host | Xem trong file `.env` trên VPS (`cat .env`) |
