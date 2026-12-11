// Tải file về máy: bản sao lưu (JSON) và file Excel, đều tạo ngay trong trình duyệt.
import { api } from './api.js';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const BACKUP_DAYS = 30; // nhắc sao lưu khi quá chừng này ngày

export function saveFile(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Xuất Excel: tất cả các nhà, hoặc riêng một nhà. */
export async function downloadExcel(propertyId = null) {
  const res = await api.get(`/api/export.xlsx${propertyId ? `?property_id=${propertyId}` : ''}`);
  saveFile(res.filename, res.data, XLSX_TYPE);
}

/** Tải toàn bộ dữ liệu về một file JSON (app ghi lại lúc sao lưu để nhắc). */
export async function downloadBackup() {
  const res = await api.get('/api/backup');
  saveFile(res.filename, JSON.stringify(res.backup, null, 1), 'application/json');
}

/** Đã lâu chưa sao lưu (hoặc chưa bao giờ): trả về số ngày, null nếu chưa sao lưu lần nào. */
export function backupAge(lastBackup, today) {
  if (!lastBackup) return null;
  const a = Date.parse(`${lastBackup.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${today}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

export const backupDue = (lastBackup, today) => {
  const age = backupAge(lastBackup, today);
  return age === null || age >= BACKUP_DAYS;
};

export function fmtBackup(lastBackup) {
  if (!lastBackup) return 'chưa sao lưu lần nào';
  return `${lastBackup.slice(8, 10)}/${lastBackup.slice(5, 7)}/${lastBackup.slice(0, 4)} lúc ${lastBackup.slice(11, 16)}`;
}
