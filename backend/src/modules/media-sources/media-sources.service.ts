import { Injectable, NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MediaSource } from '../../database/entities/media-source.entity';
import { Customer } from '../../database/entities/customer.entity';
import { CreateMediaSourceDto } from './dto/create-media-source.dto';
import { UpdateMediaSourceDto } from './dto/update-media-source.dto';
import { AuditService } from '../audit/audit.service';
import { normalizeSearchableText } from '../../common/utils/text-normalize.util';

/** UNIQUE(name) ở DB bắt được khi 2 request tạo/đổi tên trùng nhau gần như đồng thời. */
const dbErrorCode = (err: unknown): string | undefined => {
  const e = err as { code?: string; driverError?: { code?: string } } | null | undefined;
  return e?.code ?? e?.driverError?.code;
};
const isDupEntry = (err: unknown): boolean => dbErrorCode(err) === 'ER_DUP_ENTRY';

@Injectable()
export class MediaSourcesService {
    constructor(
        @InjectRepository(MediaSource)
        private readonly mediaSourceRepo: Repository<MediaSource>,
        @InjectRepository(Customer)
        private readonly customerRepo: Repository<Customer>,
        private readonly auditService: AuditService,
    ) { }

    /**
     * @param activeOnly true = chỉ trả về nguồn CHƯA bị khoá (dùng cho dropdown
     * "Thêm khách hàng mới"). false/undefined = trả về TẤT CẢ (dùng cho trang
     * quản lý /nguon-media - admin cần thấy cả nguồn đã khoá để mở lại được).
     */
    async findAll(activeOnly = false): Promise<MediaSource[]> {
        return this.mediaSourceRepo.find({
            where: activeOnly ? { isLocked: false } : {},
            order: { sortOrder: 'ASC', id: 'ASC' },
        });
    }

    /** [B4-01] Chuẩn hoá tên (NBSP/zero-width -> dấu cách, gộp khoảng trắng, trim) - tránh "Zalo" và " Zalo" thành 2 nguồn. */
    private normalizeName(raw: string): string {
        const name = normalizeSearchableText(raw);
        if (!name) throw new BadRequestException('Tên nguồn là bắt buộc');
        return name;
    }

    async create(dto: CreateMediaSourceDto, callerId?: number): Promise<MediaSource> {
        const name = this.normalizeName(dto.name);
        const existing = await this.mediaSourceRepo.findOne({ where: { name } });
        if (existing) {
            throw new ConflictException(`Nguồn "${name}" đã tồn tại`);
        }
        const created = this.mediaSourceRepo.create({
            name,
            color: dto.color ?? '#1677ff',
            sortOrder: dto.sortOrder ?? 0,
        });
        let saved: MediaSource;
        try {
            saved = await this.mediaSourceRepo.save(created);
        } catch (err) {
            // [B4-01] 2 request cùng tên (double-click / 2 tab) đều qua bước kiểm tra ở trên -> UNIQUE ở DB chặn -> 409.
            if (isDupEntry(err)) throw new ConflictException(`Nguồn "${name}" đã tồn tại`);
            throw err;
        }
        if (callerId) {
            this.auditService.logActionAsync(callerId, 'CREATE_MEDIA_SOURCE', 'media_source', saved.id, null, saved);
        }
        return saved;
    }

    async update(id: number, dto: UpdateMediaSourceDto, callerId?: number): Promise<MediaSource> {
        const source = await this.mediaSourceRepo.findOne({ where: { id } });
        if (!source) {
            throw new NotFoundException('Không tìm thấy nguồn này');
        }
        const before = { ...source };

        const newName = dto.name != null ? this.normalizeName(dto.name) : null;
        if (newName && newName !== source.name) {
            const existing = await this.mediaSourceRepo.findOne({ where: { name: newName } });
            // [B4-02] Collation _ci: đổi "facebook" -> "Facebook" tìm thấy CHÍNH nó -> không được coi là trùng.
            if (existing && existing.id !== source.id) {
                throw new ConflictException(`Nguồn "${newName}" đã tồn tại`);
            }
            // ⚠️ ĐỔI TÊN nguồn KHÔNG tự cập nhật lại các customer đang dùng tên cũ
            // (cột `customers.source` là free-text, lưu nguyên chuỗi tại thời điểm
            // tạo customer, không có FK trỏ về media_sources.id). Nghĩa là sau khi
            // đổi tên, các customer cũ vẫn hiển thị tên NGUỒN CŨ, không tự đổi
            // theo. Đây là đánh đổi có chủ đích: đơn giản hơn nhiều so với phải
            // đồng bộ ngược hàng loạt customer mỗi lần đổi tên nguồn, và tên nguồn
            // hiếm khi cần đổi sau khi đã có dữ liệu dùng nó (nên "Khoá" + tạo
            // nguồn mới thường hợp lý hơn "Đổi tên" nếu nguồn đã có nhiều customer).
            source.name = newName;
        }
        // [B4-12] `@IsOptional()` cho qua cả null -> chỉ ghi khi có giá trị (cột NOT NULL, null sẽ thành lỗi 500).
        if (dto.color != null) {
            source.color = dto.color;
        }
        if (dto.sortOrder != null) {
            source.sortOrder = dto.sortOrder;
        }

        let saved: MediaSource;
        try {
            saved = await this.mediaSourceRepo.save(source);
        } catch (err) {
            if (isDupEntry(err)) throw new ConflictException(`Nguồn "${source.name}" đã tồn tại`);
            throw err;
        }
        if (callerId) {
            this.auditService.logActionAsync(callerId, 'UPDATE_MEDIA_SOURCE', 'media_source', saved.id, before, saved);
        }
        return saved;
    }

    async setLocked(id: number, isLocked: boolean, callerId?: number): Promise<MediaSource> {
        const source = await this.mediaSourceRepo.findOne({ where: { id } });
        if (!source) {
            throw new NotFoundException('Không tìm thấy nguồn này');
        }
        const before = { id: source.id, name: source.name, isLocked: source.isLocked };
        source.isLocked = isLocked;
        const saved = await this.mediaSourceRepo.save(source);
        if (callerId) {
            this.auditService.logActionAsync(
                callerId,
                isLocked ? 'LOCK_MEDIA_SOURCE' : 'UNLOCK_MEDIA_SOURCE',
                'media_source',
                saved.id,
                before,
                { id: saved.id, name: saved.name, isLocked: saved.isLocked },
            );
        }
        return saved;
    }

    async remove(id: number, callerId?: number): Promise<{ deleted: true }> {
        const source = await this.mediaSourceRepo.findOne({ where: { id } });
        if (!source) {
            throw new NotFoundException('Không tìm thấy nguồn này');
        }

        // Bảo vệ: không cho xoá cứng nếu đang có customer dùng nguồn này - vì
        // cột source là free-text (không FK), xoá vẫn để lại chuỗi "mồ côi"
        // trên các customer cũ - dữ liệu KHÔNG hỏng (vẫn hiển thị đúng tên) chỉ
        // là user không thể chọn lại tên đó cho customer MỚI khi cần lọc/thêm
        // nữa. Chặn ở đây để tránh xoá nhầm nguồn quan trọng - gợi ý dùng
        // "Khoá" thay vì "Xoá" khi nguồn đã có dữ liệu gắn vào.
        const inUseCount = await this.customerRepo.count({ where: { source: source.name } });
        if (inUseCount > 0) {
            throw new BadRequestException(
                `Không thể xoá "${source.name}" vì đang có ${inUseCount} khách hàng dùng nguồn này. Hãy dùng chức năng Khoá thay vì Xoá.`,
            );
        }

        // [AUDIT] chụp snapshot TRƯỚC remove() - TypeORM xoá `id` khỏi entity sau khi xoá.
        const snapshot = { ...source };
        await this.mediaSourceRepo.remove(source);
        if (callerId) {
            this.auditService.logActionAsync(callerId, 'DELETE_MEDIA_SOURCE', 'media_source', id, snapshot, null);
        }
        return { deleted: true };
    }
}