# Rà soát hệ thống 14/12/2026 - danh sách case & spec bảo vệ

Mỗi case có id; spec tương ứng mang id trong tên test để `npx jest -t "<id>"` chạy lại được.

| Id | Mức | Lỗi trước khi sửa (đã đo thực tế) | Sửa | Spec |
|---|---|---|---|---|
| LR-RACE-01 | Cao | 3 lệnh duyệt song song 1 đơn phép năm 3 ngày -> cả 3 trả 200, quỹ phép 8.5 về -0.5 | `approve()` chốt trạng thái bằng `UPDATE ... WHERE id AND status='pending'`, chỉ request thắng mới trừ phép; request thua nhận 409. Bổ sung 22/12/2026 (commit 2d6f74e, C-LEAVE-3): chốt trạng thái + trừ phép trong CÙNG 1 transaction, trừ bằng UPDATE có điều kiện `annual_leave_balance >= totalDays` (2 đơn KHÁC NHAU duyệt song song không làm số dư âm; không đủ phép -> 400, đơn vẫn Chờ duyệt) | `leave-requests.service.spec.ts` (LR-RACE, C-LEAVE-3) |
| LR-RACE-02 | Cao | Duyệt + từ chối cùng lúc -> đơn thành REJECTED dù phép đã bị trừ | `reject()` dùng cùng UPDATE có điều kiện | như trên |
| LR-RACE-03 | Cao | Chủ đơn huỷ đúng lúc quản lý duyệt -> đơn CANCELLED nhưng phép vẫn bị trừ | `cancel()` dùng cùng UPDATE có điều kiện, thua thì giữ nguyên ảnh đính kèm | như trên |
| LR-RACE-04 | Cao | 2 lần sửa hộ đơn APPROVED cùng lúc -> hoàn/trừ phép 2 lần | Kiểm tra đủ phép trước, ghi đơn bằng UPDATE có điều kiện (trạng thái + loại phép + số ngày đã đọc), chỉ request thắng mới hoàn/trừ | như trên |
| LR-RACE-05 | Cao | Đưa đơn vào thùng rác đúng lúc đơn vừa bị sửa số ngày -> hoàn theo số ngày cũ | Điều kiện UPDATE của `trash()` khớp thêm loại phép + số ngày | như trên |
| DEP-NEXT-01 | Cao | Next.js 16.4.3 dính các advisory (rò rỉ cache `use cache`, bypass SVG ở image optimizer, lộ cookie HttpOnly ở Edge route, chèn response chéo client) | Nâng `next` + `eslint-config-next` lên 16.4.6 | `npm audit --omit=dev` (không còn `next`) |
| TZ-FILTER-01 | Trung bình | Lọc ngày ở Nhật ký hệ thống / Lịch sử công việc / Khách hàng (Ngày nhập thực tế, thùng rác) lệch 7 tiếng: log 06:30 sáng 14/12 VN hiện ở ngày 13/12; FE gửi ISO thì `toDate` còn bị cộng thừa 1 ngày | `vnFilterBoundUtc()` quy `YYYY-MM-DD` về mốc 00:00 VN (UTC), chuỗi ISO là mốc tuyệt đối | `common/utils/date-filter-tz.spec.ts`, `periodic-task-audit.service.spec.ts` |
| TZ-FILTER-02 | Trung bình | Dọn dẹp log theo khoảng ngày (nút cũ) xoá lệch 7 tiếng và phụ thuộc giờ bấm nút | `vnCalendarDay()` quy về ngày VN, xoá `[00:00 VN ngày đầu, 00:00 VN ngày sau ngày cuối)`; FE gửi `YYYY-MM-DD` | `date-filter-tz.spec.ts` |
| TZ-LEAVE-01 | Trung bình | 00:00-07:00 sáng VN, đơn xin nghỉ cho hôm qua không bị đánh dấu "bổ sung" (server Vercel chạy UTC) | `computeIsSupplementary()` so theo ngày VN | `date-filter-tz.spec.ts` |
| PAGE-LIMIT-01 | Thấp | `/users?page=-5` -> OFFSET âm 500; `/customers/assigned?page=abc` -> 500; `limit` rác -> NaN | `safePage` / `safeLimit` (trần 100-200), log chấm công `@Max(1000)` | `common/utils/pagination.util.spec.ts` |
| SORT-01 | Thấp | `/customers/stats/deposits?sortOrder=asc` -> TypeORMError 500 | `safeSortOrder` nhận cả chữ thường | như trên |
| PARAM-ID-01 | Thấp | 45 route `:id` không có ParseIntPipe -> `GET/PATCH/DELETE /customers/abc` ra 500 kèm câu lỗi SQL "Unknown column 'NaN'" | ParseIntPipe cho customers / users / leave-requests | `common/route-param-ids.spec.ts` (quét tĩnh mọi controller) |
| UX-STORAGE-01 | Thấp | Trình duyệt chặn localStorage (Safari riêng tư...) có thể làm vỡ layout dashboard | Bọc try/catch đọc/ghi `sidebar_collapsed` | - |

## Kiểm chứng sau khi sửa (local, backend TZ=UTC như Vercel)

- Quét 185 route GET với id/page/limit/ngày/sắp xếp rác: 11 route lỗi 5xx -> 0.
- 3 lệnh duyệt song song: 1 thành công, 2 bị từ chối, quỹ phép 8.5 -> 5.5 (đúng). 2 lần sửa song song: 1 thành công, 1 nhận 409, quỹ phép đúng.
- Log tạo 06:30 sáng 14/12 VN: lọc 13/12 -> 0 dòng, lọc 14/12 -> 1 dòng (cả kiểu `YYYY-MM-DD` lẫn ISO từ FE).

## Còn lại (không sửa trong đợt này)

- `exceljs` -> `archiver` -> `glob@7` / `minimatch@3` (6 advisory moderate): bản vá duy nhất là đổi major exceljs; các đường glob này chỉ dùng khi nén file nội bộ, không nhận mẫu glob từ người dùng.
- `@sentry/bundler-plugins` -> `minimatch@10.2.6` (FE + BE): chỉ chạy lúc build.
- Công cụ dev của FE (vitest / vite / typescript-eslint) có advisory nhưng không đưa lên production.

## Đợt rà soát tiếp theo 22/12/2026 (commit 2d6f74e)

Đợt này (lỗi, race condition, rate limit, bảo mật) không lập bảng case trong file này. Mã case nằm trong comment code và tên test, lọc lại bằng `npx jest -t "<mã>"` hoặc grep: `SECURITY-*` (vd `SECURITY-BF-01`, `SECURITY-RL-01/02`, `SECURITY-ADMS-01`, `SECURITY-CRON-01`), `A1-*`/`A2-*` (tài khoản, phân quyền), `B1-*`..`B5-*` (khách hàng, báo cáo, UTM, nhóm liên kết), `C-LEAVE-*`/`C-TASK-*`/`C-ATT-*` (nghỉ phép, công việc, chấm công), `S1`..`S9`/`F-1`/`K1`/`K2`/`N4`/`N7` (lưu trữ, fanpage, KPI, hướng dẫn, keep-alive). Quy ước chống race / rate limit / lưu file rút ra từ đợt này: `SKILL_NESTJS_BACKEND.md` mục 8, 16, 17.
