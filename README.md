# VHT Agent UI

UI chat tiếng Việt dùng chung public API của **VHT-Agent-Backend** và **VHT-Agent-Backend-DSH**. Chạy độc lập; không cần cài dependency, build frontend hoặc thay backend.

## Chạy nhanh

Yêu cầu Node.js 22+. Trong workspace hiện tại `start.sh` tự tìm Node đi kèm Codex nếu Node chưa có trong PATH.

```bash
git clone https://github.com/8qii/VHT-Agent-UI.git
cd VHT-Agent-UI
cp .env.example .env
./start.sh
```

Nếu đã có source, chỉ cần vào thư mục `VHT-Agent-UI` và chạy `./start.sh`.

Mở **http://127.0.0.1:5173**. Nếu có Node trong PATH, có thể dùng `npm start` hoặc `npm run dev` (watch server).

Backend và agent cần được chạy bằng launcher của stack tương ứng. UI không tự khởi động runtime, đổi LLM, sửa `.vht/development.env` hay thực hiện migration.

Hai launcher hiện tại cùng dùng `5062`. Vì vậy `.env.example` để cả hai URL ở `http://127.0.0.1:5062`. Lựa chọn trong UI chỉ đổi endpoint client; **không đổi runtime đang phục vụ cổng đó**. Nếu muốn kết nối hai stack đồng thời, cho chúng dùng cổng khác nhau rồi cấu hình:

```dotenv
VHT_BACKEND_URL=http://127.0.0.1:5062
VHT_DSH_BACKEND_URL=http://127.0.0.1:5063
VHT_GATEWAY_URL=https://deploy.harriot.io.vn
HOST=127.0.0.1
PORT=5173
```

Sau khi đổi `.env`, khởi động lại UI. URL cũng có thể có deployment path prefix. Không đặt credentials trong URL.

Để dùng Admin `…0001` với Backend DSH local, launcher dev cấp riêng `VHT_UI_LOCAL_ADMIN_KEY` cho UI. Backend local xác minh JWT với cùng khóa riêng, issuer `VHT.LocalDev` và audience `VHT.LocalBackend`. Mở `http://127.0.0.1:5173`: UI chỉ chuyển token tới `127.0.0.1:5062`. Không dùng khóa của Identity thật hoặc bật chế độ này khi triển khai.

## Sử dụng

- Nhấn nút backend ở góc phải để chọn stack và xác thực.
- **Server · 35.0.0.102:** mở UI tại `http://127.0.0.1:5173`, chọn **Server**, nhập **x-user-id** (UUID), **Tên đăng nhập** và **Mật khẩu** của cùng tài khoản Identity, rồi chọn **Lưu kết nối**. UI đăng nhập qua `/identity/api/auth/login` và dùng access token do Identity cấp để gọi `/chatbot/api/...` qua Gateway. UUID chỉ dùng để đối chiếu với tài khoản và tách lịch sử; Gateway xác thực bằng JWT.
- Tab chỉ giữ access token trong bộ nhớ. Sau khi tải lại trang hoặc token hết hạn, đăng nhập lại để mở đúng lịch sử. Mật khẩu và refresh token không được ghi vào bộ nhớ trình duyệt lâu dài. `VHT_GATEWAY_URL` cấu hình origin HTTPS của Gateway; lựa chọn Server dùng origin này thay cho `VHT_MCP_REAL_URL`.
- Development: nhập `X-Demo-User`; mặc định là user ID `00000000-0000-0000-0000-000000000001`. Backend phải bật cơ chế demo header và cấp quyền cho user đó.
- Bearer: token chỉ giữ trong bộ nhớ của tab, không ghi localStorage hoặc URL. Khi tải lại, nhập token để khôi phục lịch sử đúng tài khoản.
- Cookie: gửi `credentials: include`. Lịch sử chỉ giữ trong tab vì UI không biết danh tính cookie để phân vùng dữ liệu local. Cookie của origin backend khác không tự chuyển sang origin proxy; dùng kết nối trực tiếp/deployment cùng origin thích hợp và kiểm tra auth thật.
- Nhập tin nhắn, **Enter** gửi, **Shift+Enter** xuống dòng; **Ctrl+K / ⌘K** mở chat mới.
- Mọi câu hỏi dùng cùng chat flow, không chọn capability hay phân loại prompt.
- Lịch sử local cho demo/bearer tách theo endpoint, backend, mode và fingerprint danh tính. Reload khôi phục run đang chạy bằng GET; không POST prompt lại.
- Lần gửi bị mất receipt có nút **Thử lại lần gửi này**, giữ session và idempotency key. Pending submission được lưu trước POST.
- **Dừng** gửi cancellation API thật; đóng tab hoặc ngắt stream không hủy run.
- **Events** ở thanh trên mở lịch sử public SSE của câu trả lời hiện tại: snapshot, assistant.text, agent.progress, run.terminal. Nhấn từng event để xem field công khai và text fragment; nhãn cạnh VHT Agent phân biệt SSE trực tiếp, reconnect, polling và đã kết thúc. Run đã xong vẫn giữ events nhận được ở UI, kể cả sau reload; tối đa 200 event/run, text preview tối đa 1.000 ký tự/event. **Đọc snapshot SSE** chỉ GET run cũ, không POST prompt, không replay các token chưa được ghi nhận.
- Device Config V3 có hai editor config/rollback, Lưu cặp/Lưu tất cả, Try từng cặp/Try tất cả và Accept. Save lưu thẳng Backend; Accept gửi một command để Backend TRY toàn bộ rồi CREATE một Draft. Chỉ thao tác **Yêu cầu AI sửa** mới gọi Agent. Các nút dùng capability/reference của card, không lấy CLI từ lời văn. Xem [hướng dẫn Device Config](docs/device-config-review.vi.md).
- Proposal V1 giữ allowlist action cũ; V2 đọc và Accept bằng đúng revision/hash/reviewVersion. UI không tự retry mutation khi mất biên nhận; nút lấy lại biên nhận giữ nguyên request/key. Unknown khóa thực thi mới và dùng đối soát khi Backend hỗ trợ.
- Báo cáo tải bằng authenticated fetch từ artifact endpoint; lỗi 409/410/404 hiển thị rõ, không giả file thành công.

## API và các điểm sửa so với tài liệu Word

Tài liệu `docs/tích hợp FE.docx` được dùng làm tham khảo và giữ nguyên. Implementation đối chiếu với `Application/AssistantContracts.cs`, `Application/AgentChatStream.cs`, `Program.cs` và `docs/general-agent-fe-integration.md` ở cả hai backend.

| Nội dung | Contract trong UI |
|---|---|
| Tạo session | POST `/api/chat/sessions`, body chỉ `{title}`; lấy `id` |
| Gửi prompt | POST `/api/chat/sessions/{id}/prompts`, `{text,idempotencyKey}`; accepted DTO dùng **`id` làm runId**, không có `runId` riêng |
| REST status | Numeric enum 0–10; normalize thành tên lifecycle |
| SSE | `version:2`, status dạng string, event `snapshot/assistant.text/agent.progress/run.terminal` |
| Progress | **`activityState`**, không phải `state` |
| Snapshot | Replace draft bằng `text ?? ''`; terminal snapshot hydrate ngay |
| Kết thúc | GET run để xác định lifecycle, GET `/response` để replace canonical text và blocks |
| Status không terminal | Pending, Running, Uncertain, WaitingConfirmation, Executing |
| Presentation v1 | reportSummary, metricCard, table, chart, artifact, evidenceCollection, configProposal |
| Cấu hình | Actions allowlist theo canonical `id/method/url`, không suy từ prose |

SSE parser đọc UTF-8 incremental, CR/LF/CRLF, comment heartbeat và multiline data. Sequence được reset mỗi connection. Reconnect cùng run, exponential backoff; sau stream lỗi lặp/contract không hỗ trợ chuyển sang polling. Watchdog kiểm tra lifecycle mỗi 10 giây ngay cả khi stream còn mở; fallback mỗi 3 giây. Terminal hydration lỗi chỉ retry GET.

Markdown dùng **marked 17.0.5** + **DOMPurify 3.3.0**, vendored trong `public/vendor` cùng license, không cần CDN khi sử dụng. Render public content riêng với progress/evidence. Unknown blocks bị bỏ qua; không gọi provenance hoặc stringify payload nội bộ. BAR không âm hiển thị bar; dạng chart khác hiển thị bảng giá trị để giữ ý nghĩa dữ liệu. Table giới hạn 200 dòng, evidence card 25 records, chart 100 categories và ghi rõ giới hạn hiển thị.

UI cũng chạy trên HTTP qua IP máy chủ: UUID dùng `crypto.getRandomValues` khi `randomUUID` không có; fingerprint danh tính dùng **js-sha256 0.11.1** (MIT, vendored) khi `crypto.subtle` không có. Các scope lịch sử vẫn dùng cùng SHA-256 trên HTTP/HTTPS.

## Proxy và triển khai

Node proxy local `/backend/{goose|dsh}/api/chat/...` chuyển stream và auth tới URL cố định từ env, không nhận arbitrary target từ browser. Auth header/cookie được chuyển tiếp, secrets không log, dữ liệu chat không được cache. Mặc định server chỉ lắng nghe `127.0.0.1`.

Proxy giúp chạy nhanh local và **không chứng minh production CORS/IAM**. Để kiểm tra CORS thật, nhập backend URL trong phần kết nối trực tiếp. Không dùng `no-cors`. Production cần reverse proxy/TLS/auth/CORS theo deployment, xác minh cookie/owner isolation và bảo vệ quyền truy cập proxy nếu mở ra mạng.

## Kiểm chứng

```bash
node --test test/*.test.js
```

`test/browser-smoke.mjs` dùng Playwright nếu được cài, hoặc biến `PLAYWRIGHT_MODULE` trỏ tới module có sẵn. Nó chạy API fixture độc lập trên cổng ngẫu nhiên; không gọi agent, LLM hoặc endpoint thực thi thật.

```bash
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs node test/browser-smoke.mjs
```

Kết quả chi tiết và giới hạn live ở `VERIFICATION.md`.

## Chạy trên máy chủ với systemd user

Đặt source ở `~/VNC/VHT-Agent-UI`. Cần Node22+ trong PATH hoặc tại `~/.local/share/vht-node/current/bin/node` (cài bản chính thức từ nodejs.org và kiểm tra SHASUMS256).

Ví dụ backend đang chạy cùng máy ở cổng5062, UI mở cổng5173:

```dotenv
VHT_BACKEND_URL=http://127.0.0.1:5062
VHT_DSH_BACKEND_URL=http://127.0.0.1:5062
HOST=0.0.0.0
PORT=5173
```

Ghi các dòng trên vào `.env`, rồi chạy:

```bash
mkdir -p ~/.config/systemd/user
cp deploy/vht-agent-ui.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now vht-agent-ui.service
loginctl enable-linger "$USER"
```

UI tự chạy lại khi tiến trình dừng và khởi động cùng user manager sau reboot. Linger giữ service hoạt động khi đăng xuất; một số máy cần admin bật tùy chính sách.

```bash
systemctl --user status vht-agent-ui.service
journalctl --user -u vht-agent-ui.service -n 50 --no-pager
systemctl --user restart vht-agent-ui.service
```

Mở `http://<server-ip>:5173`. UI proxy tới backend nội bộ và sử dụng auth đang được backend cấu hình. UUID/history có fallback cho HTTP qua IP. Với deployment Internet, cấu hình reverse proxy HTTPS và cơ chế auth tương ứng.

Để đăng nhập **Server · 35.0.0.102**, mở tunnel từ máy của bạn rồi truy cập `http://127.0.0.1:15173`:

```bash
ssh -N -L 127.0.0.1:15173:127.0.0.1:5173 35.0.0.102
```

Giữ phiên SSH mở khi sử dụng UI. Mật khẩu Identity đi qua tunnel; cổng HTTP của server từ chối đăng nhập khi truy cập trực tiếp qua IP.

Ở chế độ server (`VHT_UI_GATEWAY_ONLY=true`), UI đăng nhập với Identity qua Gateway, sau đó gửi JWT tới Backend Agent trên `http://127.0.0.1:5062` qua proxy nội bộ của UI. Backend xác thực JWT cho mỗi request chat.

Khi đã có hostname HTTPS cho UI, đặt `VHT_UI_PUBLIC_HTTPS_ORIGIN=https://<hostname-ui>`. Reverse proxy trên cùng máy chuyển toàn bộ origin đó tới `http://127.0.0.1:5173`, giữ `Host` của người dùng và đặt `X-Forwarded-Proto: https` dựa trên kết nối đã mã hóa. Giữ SSE ở chế độ không buffer. Chỉ đặt biến này sau khi route HTTPS đã sẵn sàng: truy cập cổng HTTP bằng IP sẽ chuyển hướng tới origin HTTPS để đăng nhập Gateway.

## True model-text streaming

Paired DSH source now supports optional `textSource=model_stream` previews in existing `assistant.text` SSE.
Enable `DshAcp:TextStreamingEnabled` on the updated Backend/Agent after required migrations; UI alone cannot
recover upstream buffered tokens. UI shows actual received text with update count and browser-observed
first-text delay since SSE connection. `committed_message` bursts are labeled generic SSE, not model streaming.
Canonical `/response` still replaces previews. Documents/Config/structured text may remain held by Backend guards.

## Hoạt động model/tool

Mỗi lượt có mục **Hoạt động** dưới câu trả lời. Mở để xem model/tool đang chạy, đồng hồước tính, trạng thái và duration runtime khi kết thúc. Timeline nhận qua activityDetail/activitySnapshot trên SSE; khi mở run cũ hoặc kết thúc, UI dùng GET /api/chat/runs/{runId}/activity (cùng auth). Bấm **Đọc lại timeline** để refresh. Mở từng dòng để xem metadataJSON, không có prompt/reasoning/input-output. Reload không gửi lại prompt. Cùng tool gọi nhiều lần/song song vẫn là những dòng riêng theo spanId.

Tổng thời gian lấy Backendwallclock, không cộng các span song song. Chưa có log/Backend cũ được ghi rõ; thiếuend không tự coi thành công. Đồng hồ đang chạy làước tính; mất kết nối thì trạng thái có thể cũ. UI giữ tối đa1000spans/run và báo giới hạn.


Chi tiết hoạt động (28/10/2026): mở Hoạt động để đọc owner-authorized `/api/chat/runs/{runId}/trace` bằng cùng Backend/tài khoản đang chat. Mỗi tool ghép theo call ID và runtime binding; Model ghép theo model call ID. create_mcp hiển thị domain, skill hiển thị tên kỹ năng. Mở bước Model xem messages theo vai trò, schemas/cấu hình và đầu ra; mở tool xem arguments/result. Khung nội dung có scroll riêng; metadata nằm trong disclosure phụ. Đây là các bản ghi đã thu, không suy diễn suy luận ẩn hoặc coi tool result là câu trả lời đã kiểm chứng.

Trace chỉ giữ trong bộ nhớ tab (tối đa3run,1000events/8MiB mỗi run; mỗi khung nội dung160k ký tự và báo giới hạn), không đưa prompt/result vào localStorage hoặc event journal. Khi panel đang mở và run đang chạy, đọc bổ sung qua GET3s/lần; SSE timing/text hiện có giữ nguyên. Mỗi lượt đọc tối đa2page100events/page, còn trang có nút Đọc tiếp chi tiết. Scope/backend/account đổi sẽ xóa cache.404/401/403/trace disabled/expired/thiếu capture hiện rõ, không tự đổi tài khoản/Backend hoặc sinh payload thay thế.
# So sánh Native grouped / MCP grouped local

Thanh trên cùng có bộ chọn **Native grouped** (5067) / **MCP grouped** (5068). Hai proxy có URL cấu hình `VHT_NATIVE_GROUPED_URL`, `VHT_MCP_GROUPED_URL`; hai lựa chọn Backend cũ được giữ. Chọn sandbox tự dùng demo user `00000000-0000-0000-0000-000000000003`. Lịch sử tách theo service/URL/owner; chuyển service chỉ ngắt observer GET, không hủy run. Mở **Hoạt động** để xem prompt/schema/tool args/result/timing và token input/output cộng dồn, input lớn nhất mỗi request, tỷ lệ có usage. Thống kê trace giới hạn không phải tự động chấm chất lượng.

Hai service được dựng riêng tại `sandboxes/grouped-chat/` của workspace VNC; xem `README.vi.md` và `RESULTS.vi.md` tại đó để biết cách start/stop, ground truth và giới hạn. Nguồn LAB synthetic; Documents/execution production chưa được cấu hình trong sandbox này.

## Real customer comparison deployment

`VHT_NATIVE_FULL_REAL_URL` selects the Native full Backend and `VHT_NATIVE_REAL_URL` selects Native grouped. These URLs are used by the server proxy. The Server 102 option in the current UI uses `VHT_GATEWAY_URL` and requires a real Identity account.
