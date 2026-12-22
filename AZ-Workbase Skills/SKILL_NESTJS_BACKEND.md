# NestJS Backend Development Skill - AZWorkbase

## Skill Purpose
Guide development of NestJS backend for AZWorkbase project following strict architectural patterns, security best practices, and maintainability standards.

## When to Use This Skill
- Creating any NestJS module, controller, service, or entity
- Writing API endpoints for AZWorkbase
- Implementing authentication or authorization logic
- Database operations using TypeORM
- Error handling and validation

## Core Principles

### 1. Project Structure (ĐÃ CẬP NHẬT khớp code thật — xem thêm `../backend/README.md` mục 2-3)

> ⚠️ Block dưới đây từng là scaffold GỐC lúc khởi tạo dự án (module mẫu `data-sharing`, deploy PM2 qua
> `ecosystem.config.js`) — đã lỗi thời hoàn toàn. Dự án hiện **deploy Vercel Serverless**
> (`vercel.json`, không dùng PM2/`ecosystem.config.js`), và logic "chia sẻ dữ liệu" nằm trong
> `customers/` (assignment) + `link-groups/` (quản lý chính/phụ theo nhóm), KHÔNG có module
> `data-sharing/` riêng. Danh sách module dưới đây lấy trực tiếp từ `ls backend/src/modules/` — nếu
> thấy lệch khi đọc lại (module mới được thêm), tin theo `ls` thật, không tin bảng này.

```
backend/
├── src/
│   ├── common/                # decorators, enums, filters, guards (gồm 2 guard throttler), interceptors, utils,
│   │                          # security/ (helmet headers, client-ip, cron-secret, adms-source, khoá IP), observability/
│   ├── config/                 # database.config.ts (đọc từ biến môi trường)
│   ├── database/
│   │   ├── entities/            # ⭐ NGUỒN SỰ THẬT — luôn đọc trước khi sửa field
│   │   ├── migrations/          # xem SKILL_DATABASE_MANAGEMENT.md mục 5 — luôn `ls | sort | tail`
│   │   ├── seeds/, import/       # seed dữ liệu mẫu, import Excel/CSV marketing data
│   ├── integrations/
│   │   └── zk-device/            # giao thức TCP thô máy chấm công, chạy ĐỘC LẬP không qua NestJS DI
│   ├── modules/                  # 1 module = 1 domain nghiệp vụ, danh sách thật hiện tại:
│   │   │   # (37 module tính tới 22/12/2026 — liệt kê theo nhóm, tên thư mục đúng như `ls`)
│   │   ├── auth/, users/, roles/, permissions/, positions/, departments/, ui-visibility/, user-preferences/
│   │   ├── customers/            # CRUD + assignment (chia data) + nạp/rút + import Excel + lịch sử
│   │   ├── customer-statuses/, deposits/, bulk-operations/, assignment-groups/, media-sources/
│   │   ├── utms/, link-groups/   # link-groups: Category/Group liên kết + Quản lý chính/phụ theo Group
│   │   ├── fanpages/, fanpage-kpi/  # Page + số liệu KPI do bot-kpi-fanpage gửi lên
│   │   ├── periodic-tasks/, periodic-task-statuses/, periodic-task-supervisors/
│   │   ├── leave-requests/, leave-types/, attendance-export/
│   │   ├── zk-device/            # module NestJS wrap quanh integrations/zk-device (controller/cron/ADMS)
│   │   ├── notifications/, push/, sidebar-badges/
│   │   ├── reports/, market-news/, guides/, shared-fonts/
│   │   ├── uploads/, storage/    # Backblaze B2 (presigned URL) — xem mục 17
│   │   └── audit/, retention/, system/
│   ├── keep-alive/                # endpoint công khai giữ kết nối DB (UptimeRobot gọi) — có rate limit theo IP (20/phút)
│   ├── database.config.ts
│   ├── vercel.ts                  # entry point khi chạy dạng Vercel Serverless Function
│   ├── app.controller.ts          # Landing page tại "/"
│   └── main.ts                    # Bootstrap: CORS, Swagger, ValidationPipe, cache app cho serverless
├── scripts/                      # Script test/tiện ích ĐỘC LẬP, KHÔNG phải code sản phẩm
│   ├── test-b2-presign.ts         # vd: test presigned URL Backblaze B2 (npm run b2:test-presign)
│   ├── guides-sync.ts             # npm run guides:sync (dry-run) / -- --apply
│   ├── sim-cross-delete.mjs       # npm run sim:cross-delete — GHI DB, chỉ chạy với DB localhost
│   └── security-loadtest/         # thử dồn dập login/race — CHỈ chạy local, tự thoát nếu không phải localhost
├── test/
├── .env.development.example      # mẫu để commit — KHÔNG chứa giá trị thật
├── .env.development               # giá trị thật, gitignored, KHÔNG commit
├── .env.production                # giá trị thật, gitignored — production dùng Vercel Dashboard, KHÔNG file này
├── vercel.json                    # cấu hình deploy Serverless (xem mục 14 file này)
├── package.json
├── tsconfig.json
└── README.md                      # setup nhanh — bổ sung cho skill file này, đọc cả 2
```

### 2. Module Development Pattern

> ⚠️ Ví dụ Customer Module bên dưới là scaffold GỐC, chỉ để minh hoạ thứ tự Entity → DTO → Service → Controller → Module.
> Nó lệch code thật ở nhiều chỗ, KHÔNG chép nguyên: (1) không có bảng/module `data_sharing` — chia data qua
> `customer_assignments` (mục 12); (2) `source` là chữ tự do, `status` là mã trong bảng `customer_statuses` (không phải
> enum); (3) mọi `@Param('id' | '...Id')` kiểu số PHẢI qua `ParseIntPipe` (spec quét tĩnh `common/route-param-ids.spec.ts`,
> case PARAM-ID-01); (4) `page`/`limit`/`sortOrder` qua `safePage`/`safeLimit`/`safeSortOrder` (`common/utils/pagination.util.ts`);
> (5) phân quyền theo `scope` từ `PermissionGuard` (`@GetPermissionScope()`), không so `userRole === 'employee'`;
> (6) tìm kiếm `LIKE` phải escape `%`/`_`/`\` (xem `users.service.ts` A1-LIKE); (7) "kiểm tra rồi ghi" phải chống race (mục 16).

**Always follow this sequence:**
1. Create Entity (TypeORM)
2. Create DTOs (Data Transfer Objects)
3. Create Service (Business logic)
4. Create Controller (HTTP layer)
5. Create Module (Dependency injection)
6. Write Unit Tests

**Example - Customer Module:**

```typescript
// 1. Entity (database/entities/customer.entity.ts)
import { Entity, Column, PrimaryGeneratedColumn, ManyToOne, OneToMany, CreateDateColumn, UpdateDateColumn, DeleteDateColumn } from 'typeorm';
import { User } from './user.entity';
import { Department } from './department.entity';
import { Deposit } from './deposit.entity';

@Entity('customers')
export class Customer {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 100 })
  name: string;

  @Column({ length: 20 })
  phone: string;

  @Column({ length: 255, nullable: true })
  email: string;

  @Column({
    type: 'enum',
    enum: ['Facebook', 'TikTok', 'Google', 'Instagram', 'Other'],
  })
  source: string;

  @Column({ length: 100, nullable: true })
  campaign: string;

  @ManyToOne(() => User, { nullable: false })
  salesUser: User;

  @Column({ name: 'sales_user_id' })
  salesUserId: number;

  @Column({
    type: 'enum',
    enum: ['closed', 'pending', 'potential', 'lost'],
    default: 'pending',
  })
  status: string;

  @Column({ length: 100, nullable: true })
  broker: string;

  @Column({ type: 'date', nullable: true })
  closedDate: Date;

  @ManyToOne(() => Department, { nullable: false })
  department: Department;

  @Column({ name: 'department_id' })
  departmentId: number;

  @Column({ type: 'text', nullable: true })
  note: string;

  @ManyToOne(() => User, { nullable: false })
  createdByUser: User;

  @Column({ name: 'created_by' })
  createdBy: number;

  @ManyToOne(() => User, { nullable: true })
  updatedByUser: User;

  @Column({ name: 'updated_by', nullable: true })
  updatedBy: number;

  @OneToMany(() => Deposit, deposit => deposit.customer)
  deposits: Deposit[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at' })
  deletedAt: Date;
}

// 2. DTOs (modules/customers/dto/create-customer.dto.ts)
import { IsString, IsEmail, IsEnum, IsOptional, IsInt, Length, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateCustomerDto {
  @ApiProperty({ example: 'Nguyen Van A' })
  @IsString()
  @Length(1, 100)
  name: string;

  @ApiProperty({ example: '0901234567' })
  @IsString()
  @Matches(/^(09|08|07|03|05)[0-9]{8}$/, {
    message: 'Phone must be valid Vietnamese phone number',
  })
  phone: string;

  @ApiProperty({ example: 'customer@example.com', required: false })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiProperty({ enum: ['Facebook', 'TikTok', 'Google', 'Instagram', 'Other'] })
  @IsEnum(['Facebook', 'TikTok', 'Google', 'Instagram', 'Other'])
  source: string;

  @ApiProperty({ example: 'Q4 Campaign 2024', required: false })
  @IsOptional()
  @IsString()
  campaign?: string;

  @ApiProperty({ example: 5 })
  @IsInt()
  salesUserId: number;

  @ApiProperty({ enum: ['closed', 'pending', 'potential', 'lost'], default: 'pending' })
  @IsOptional()
  @IsEnum(['closed', 'pending', 'potential', 'lost'])
  status?: string;

  @ApiProperty({ example: 'XM Global', required: false })
  @IsOptional()
  @IsString()
  broker?: string;

  @ApiProperty({ example: '2024-01-15', required: false })
  @IsOptional()
  closedDate?: Date;

  @ApiProperty({ example: 1 })
  @IsInt()
  departmentId: number;

  @ApiProperty({ example: 'VIP customer', required: false })
  @IsOptional()
  @IsString()
  note?: string;
}

// 3. Service (modules/customers/customers.service.ts)
import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Customer } from '../../database/entities/customer.entity';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';

@Injectable()
export class CustomersService {
  constructor(
    @InjectRepository(Customer)
    private customersRepository: Repository<Customer>,
  ) {}

  async create(createDto: CreateCustomerDto, userId: number): Promise<Customer> {
    const customer = this.customersRepository.create({
      ...createDto,
      createdBy: userId,
    });
    return await this.customersRepository.save(customer);
  }

  async findAll(userId: number, userRole: string, page = 1, limit = 20, filters: any) {
    const queryBuilder = this.customersRepository
      .createQueryBuilder('customer')
      .leftJoinAndSelect('customer.salesUser', 'salesUser')
      .leftJoinAndSelect('customer.department', 'department')
      .where('customer.deletedAt IS NULL');

    // RBAC: Employee sees only own + shared
    if (userRole === 'employee') {
      queryBuilder.andWhere(
        '(customer.createdBy = :userId OR customer.id IN (SELECT customer_id FROM data_sharing WHERE shared_with_user_id = :userId))',
        { userId }
      );
    }

    // Apply filters
    if (filters.departmentId) {
      queryBuilder.andWhere('customer.departmentId = :departmentId', {
        departmentId: filters.departmentId,
      });
    }

    if (filters.salesUserId) {
      queryBuilder.andWhere('customer.salesUserId = :salesUserId', {
        salesUserId: filters.salesUserId,
      });
    }

    if (filters.status) {
      queryBuilder.andWhere('customer.status = :status', { status: filters.status });
    }

    if (filters.search) {
      queryBuilder.andWhere(
        '(customer.name LIKE :search OR customer.phone LIKE :search OR customer.email LIKE :search)',
        { search: `%${filters.search}%` }
      );
    }

    // Pagination
    const skip = (page - 1) * limit;
    queryBuilder.skip(skip).take(limit);

    const [data, total] = await queryBuilder.getManyAndCount();

    return {
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(id: number, userId: number, userRole: string): Promise<Customer> {
    const customer = await this.customersRepository.findOne({
      where: { id },
      relations: ['salesUser', 'department', 'deposits'],
    });

    if (!customer) {
      throw new NotFoundException(`Customer #${id} not found`);
    }

    // RBAC check
    if (userRole === 'employee') {
      const hasAccess = await this.checkAccess(id, userId);
      if (!hasAccess) {
        throw new ForbiddenException('You do not have access to this customer');
      }
    }

    return customer;
  }

  async update(id: number, updateDto: UpdateCustomerDto, userId: number, userRole: string): Promise<Customer> {
    const customer = await this.findOne(id, userId, userRole);

    // Check edit permission for shared data
    if (userRole === 'employee' && customer.createdBy !== userId) {
      const permission = await this.getPermission(id, userId);
      if (permission !== 'edit') {
        throw new ForbiddenException('You only have view permission for this customer');
      }
    }

    Object.assign(customer, updateDto);
    customer.updatedBy = userId;

    return await this.customersRepository.save(customer);
  }

  async remove(id: number, userId: number, userRole: string): Promise<void> {
    const customer = await this.findOne(id, userId, userRole);

    if (userRole === 'employee' && customer.createdBy !== userId) {
      throw new ForbiddenException('You can only delete your own customers');
    }

    await this.customersRepository.softDelete(id);
  }

  private async checkAccess(customerId: number, userId: number): Promise<boolean> {
    const customer = await this.customersRepository.findOne({
      where: { id: customerId },
    });

    if (customer.createdBy === userId) {
      return true;
    }

    // Check if shared
    const shared = await this.customersRepository.query(
      'SELECT 1 FROM data_sharing WHERE customer_id = ? AND shared_with_user_id = ?',
      [customerId, userId]
    );

    return shared.length > 0;
  }

  private async getPermission(customerId: number, userId: number): Promise<string> {
    const result = await this.customersRepository.query(
      'SELECT permission FROM data_sharing WHERE customer_id = ? AND shared_with_user_id = ?',
      [customerId, userId]
    );

    return result[0]?.permission || 'none';
  }
}

// 4. Controller (modules/customers/customers.controller.ts)
import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  Request,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { CustomersService } from './customers.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';

@ApiTags('customers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Post()
  @ApiOperation({ summary: 'Create new customer' })
  @ApiResponse({ status: 201, description: 'Customer created successfully' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  create(@Body() createDto: CreateCustomerDto, @Request() req) {
    return this.customersService.create(createDto, req.user.id);
  }

  @Get()
  @ApiOperation({ summary: 'Get all customers with filters' })
  @ApiResponse({ status: 200, description: 'List of customers' })
  findAll(
    @Request() req,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('departmentId') departmentId?: number,
    @Query('salesUserId') salesUserId?: number,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.customersService.findAll(
      req.user.id,
      req.user.role,
      page,
      limit,
      { departmentId, salesUserId, status, search }
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get customer by ID' })
  @ApiResponse({ status: 200, description: 'Customer found' })
  @ApiResponse({ status: 404, description: 'Customer not found' })
  findOne(@Param('id') id: string, @Request() req) {
    return this.customersService.findOne(+id, req.user.id, req.user.role);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update customer' })
  @ApiResponse({ status: 200, description: 'Customer updated' })
  update(@Param('id') id: string, @Body() updateDto: UpdateCustomerDto, @Request() req) {
    return this.customersService.update(+id, updateDto, req.user.id, req.user.role);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete customer (soft delete)' })
  @ApiResponse({ status: 200, description: 'Customer deleted' })
  @RequirePermission('customers.delete') // key PHẢI đã seed trong bảng `permissions`
  remove(@Param('id') id: string, @Request() req) {
    return this.customersService.remove(+id, req.user.id, req.user.role);
  }
}

// 5. Module (modules/customers/customers.module.ts)
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CustomersService } from './customers.service';
import { CustomersController } from './customers.controller';
import { Customer } from '../../database/entities/customer.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Customer])],
  controllers: [CustomersController],
  providers: [CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}
```

### 3. Authentication & Authorization (CRITICAL)

**JWT Strategy Setup:**

```typescript
// modules/auth/strategies/jwt.strategy.ts
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { UsersService } from '../../users/users.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    private usersService: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get('JWT_SECRET'),
    });
  }

  async validate(payload: any) {
    const user = await this.usersService.findOne(payload.sub);
    if (!user || !user.isActive) {
      throw new UnauthorizedException();
    }
    return { id: user.id, email: user.email, role: user.role };
  }
}
```

> Lưu ý: `validate()` ở trên là bản rút gọn — `req.user` thật còn mang thêm `departmentId`, `positionId`, `isRootAdmin`
> (`PermissionGuard`/`RootAdminGuard` cần). Đọc code thật trong `modules/auth/strategies/`.

**Permission Guard (RBAC động — thay cho `RolesGuard` / `@Roles()` cũ, đã bị xoá khỏi dự án):**

```typescript
// common/decorators/require-permission.decorator.ts, common/guards/permission.guard.ts
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('customers')
export class CustomersController {
  @Delete(':id')
  @RequirePermission('customers.delete')   // đúng 1 key "resource.action" mỗi route
  remove(@Param('id') id: string, @GetUser() user) { /* ... */ }
}
```

- Key trong `@RequirePermission()` PHẢI đã được seed bằng migration vào bảng `permissions`. Key không tồn tại = khoá vĩnh viễn route
  cho MỌI role trừ `admin`.
- `role = admin` luôn có bypass (giữ ở `PermissionGuard`, `RolesService.getMyPermissions()` và mọi helper tự check quyền).
- Scope dữ liệu (`all`/`department`...) lấy qua `@GetPermissionScope()`; route chỉ Root Admin dùng `RootAdminGuard` (không có key).
- Route cố ý chỉ cần đăng nhập (vd `GET /sidebar/badges`, `GET /customer-statuses`) phải có comment giải thích lý do.
- Chi tiết + ma trận 3 tầng (Toàn cục → phòng ban → vị trí): `PERMISSIONS.md` §1.7, §1.8.
- **Luật thao tác lên tài khoản quyền cao hơn (commit 2d6f74e, A1-PRIV — `users.service.ts`):** người không phải role
  `admin` (kể cả có `users.manage` scope all/department) KHÔNG được sửa, đặt lại mật khẩu, mở khoá đăng nhập, hạ role,
  vô hiệu hoá tài khoản `admin`; Admin thường KHÔNG được đặt lại mật khẩu / vô hiệu hoá Root Admin; không ai tự đặt lại
  mật khẩu của chính mình qua endpoint quản trị (phải qua Đổi mật khẩu ở hồ sơ). Thêm hàm quản trị user mới phải giữ
  đúng các rào này.
- **Không tự xử lý việc của chính mình (C-LEAVE-2 — `leave-requests.service.ts` `assertNotOwnRequest`):** người
  không phải Admin không tự duyệt, tự sửa hộ, tự đưa vào thùng rác đơn nghỉ của chính mình. Admin giữ lối thoát hiểm.
- **Chống khoá trang Phân quyền (`[AUDIT a2]` — `roles.service.ts`):** không cho gỡ/xoá làm mất người giữ `roles.manage`
  cuối cùng, kể cả qua `DELETE /roles/:id`; kiểm tra chạy TRONG transaction sau khi khoá dòng permission `roles.manage`.

### 4. Error Handling (MANDATORY)

> Hai khối code bên dưới là bản rút gọn. Bản thật: `common/filters/http-exception.filter.ts` giữ thêm các field phụ
> của body lỗi (vd `code: 'RATE_LIMITED'`, `retryAfterSeconds` mà FE đọc), lỗi DB tạm thời trả thông điệp "Hệ thống đang
> bận...", chỉ gửi lỗi 5xx lên Sentry (4xx chỉ `logger.warn`). `main.ts` thật còn: header bảo mật helmet
> (`app.use(securityHeaders)`, `common/security/security-headers.ts`), `trust proxy` (bắt buộc cho rate limit theo IP),
> `setGlobalPrefix('api', { exclude: iclock/* })` (máy chấm công gọi `/iclock/cdata` không có prefix), Swagger có
> Basic auth / tắt được ở production. Luôn đọc file thật trước khi sửa.

**Global Exception Filter:**

```typescript
// common/filters/http-exception.filter.ts
import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const message =
      exception instanceof HttpException
        ? exception.message
        : 'Internal server error';

    const errorResponse = {
      statusCode: status,
      timestamp: new Date().toISOString(),
      path: request.url,
      method: request.method,
      message: message,
    };

    // Log bằng Logger (KHÔNG console.*), không log token/mật khẩu
    this.logger.error(
      `${request.method} ${request.url} -> ${status}`,
      exception instanceof Error ? exception.stack : undefined,
    );

    response.status(status).json(errorResponse);
  }
}
```

**Register in main.ts:**

```typescript
// main.ts
import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Global prefix
  app.setGlobalPrefix('api');

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    })
  );

  // Global exception filter
  app.useGlobalFilters(new AllExceptionsFilter());

  // CORS
  app.enableCors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
    credentials: true,
  });

  // Swagger documentation
  const config = new DocumentBuilder()
    .setTitle('AZWorkbase API')
    .setDescription('Marketing data management system')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  await app.listen(process.env.PORT || 3001);
  new Logger('Bootstrap').log(`Server running on port ${process.env.PORT || 3001}`);
}
bootstrap();
```

### 5. Database Migrations (CRITICAL)

**Always use migrations, never sync: true in production**

```typescript
// ormconfig.ts
import { TypeOrmModuleOptions } from '@nestjs/typeorm';

export const typeOrmConfig: TypeOrmModuleOptions = {
  type: 'mysql',
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  entities: [__dirname + '/../**/*.entity{.ts,.js}'],
  migrations: [__dirname + '/../database/migrations/*{.ts,.js}'],
  synchronize: false, // NEVER true in production
  logging: process.env.NODE_ENV === 'development',
};
```

> `ormconfig.ts` ở trên là minh hoạ. Cấu hình thật: `src/config/database.config.ts` (app) và
> `src/database/data-source.ts` (CLI migration). DB local/prod được dựng ban đầu bằng đồng bộ entity, nên migration
> KHÔNG chạy lại được từ DB trống (xem `CROSS_DELETE_CASES.md` mục 1.2).

**Create migration:**

```bash
npm run migration:generate --name=CreateCustomersTable   # script thật trong backend/package.json
# Migration seed dữ liệu/permission thường viết tay: đặt file <timestamp>-<Tên>.ts vào src/database/migrations/
```

**Run migrations:**

```bash
npm run migration:run      # chạy TAY sau khi deploy — Vercel không tự chạy migration
npm run migration:show     # xem migration nào chưa chạy
```

> Ví dụ commit 2d6f74e thêm `1786560000000-SeedDocumentToolsPermission` (seed quyền `document_tools.use` cho mọi role):
> thiếu bước chạy tay này thì trang "Công cụ tài liệu" bị ẩn với mọi role trừ Admin (Admin bypass mọi quyền).

### 6. Validation Rules

**Phone Number:**
- Vietnamese format: `^(09|08|07|03|05)[0-9]{8}$` — DTO khách hàng thật nhận thêm mã giữ chỗ `MISSING_<số>`:
  `^((09|08|07|03|05)[0-9]{8}|MISSING_[0-9]+)$`, và SĐT là **tuỳ chọn** (dùng `@ValidateIf`, không dùng `@IsOptional()`
  vì chuỗi rỗng `''` từ Ant Design vẫn bị `@Matches()` chặn) — xem `customers/dto/create-customer.dto.ts`
- Example: 0901234567

**Email:**
- Use `@IsEmail()` decorator
- Optional field

**Amount (FTD):**
- Positive decimal
- Max 2 decimal places
- Max value: 999,999,999.99

**Date Fields:**
- Use `@IsDateString()` or `@IsDate()`
- Format: YYYY-MM-DD
- ⚠️ `@IsDateString()` nhận cả ISO đầy đủ và ngày không có thật (`2026-02-31`). Ngày dùng làm mốc xoá/lọc hoặc body
  không qua DTO (`dto: any`) phải tự kiểm ở service: đúng `YYYY-MM-DD` + là ngày có thật (mẫu: `parseLeaveDate()` ở
  `leave-requests.service.ts`, C-ATT-4 ở `zk-device.service.ts`).
- **Khoảng ngày phải có trần** (chống quét toàn bảng, commit 2d6f74e): `/leave-requests/approved-range` 62 ngày, thống kê
  nghỉ phép 731 ngày, xuất chấm công 366 ngày, báo cáo khách hàng 1830 ngày (`reports/report-range.util.ts`). Endpoint
  mới nhận `from`/`to` phải đặt trần tương tự.

### 7. Testing Requirements

**Unit Test Template:**

```typescript
// customers.service.spec.ts
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CustomersService } from './customers.service';
import { Customer } from '../../database/entities/customer.entity';

describe('CustomersService', () => {
  let service: CustomersService;
  let repository: Repository<Customer>;

  const mockRepository = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CustomersService,
        {
          provide: getRepositoryToken(Customer),
          useValue: mockRepository,
        },
      ],
    }).compile();

    service = module.get<CustomersService>(CustomersService);
    repository = module.get<Repository<Customer>>(getRepositoryToken(Customer));
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create a customer successfully', async () => {
      const createDto = {
        name: 'Test Customer',
        phone: '0901234567',
        source: 'Facebook',
        salesUserId: 1,
        departmentId: 1,
      };

      const customer = { id: 1, ...createDto };

      mockRepository.create.mockReturnValue(customer);
      mockRepository.save.mockResolvedValue(customer);

      const result = await service.create(createDto, 1);

      expect(result).toEqual(customer);
      expect(mockRepository.create).toHaveBeenCalledWith({
        ...createDto,
        createdBy: 1,
      });
    });
  });
});
```

### 8. Security Checklist

Before any deployment:
- [ ] All passwords hashed with bcrypt (salt rounds: 10)
- [ ] JWT secrets are random and stored in .env
- [ ] SQL injection prevented (using TypeORM parameterized queries)
- [ ] XSS prevented (Helmet middleware — `common/security/security-headers.ts`, gắn bằng `app.use(securityHeaders)` trong `main.ts`)
- [ ] CORS properly configured
- [ ] Rate limiting gắn THEO ROUTE cho endpoint công khai / tốn tài nguyên (xem bảng bên dưới — KHÔNG có giới hạn toàn cục)
- [ ] Endpoint cron so secret bằng `assertCronSecretAllowQuery()` / `safeSecretEquals()` (`common/security/cron-secret.ts`, so hằng thời gian; thiếu `CRON_SECRET` -> 503)
- [ ] Biến môi trường bảo mật đã đặt ở Vercel: `FIREWALL_BYPASS_SECRET` (BE trùng FE), `ZK_ADMS_ALLOWED_IPS` (tuỳ chọn), `CRON_SECRET`
- [ ] Input validation on all DTOs
- [ ] Soft delete for sensitive data (no hard deletes)
- [ ] Audit logs for critical actions

**Rate Limiting Setup (thực tế — `@nestjs/throttler`, KHÔNG dùng `express-rate-limit`):**

`ThrottlerModule.forRoot()` trong `app.module.ts` chỉ đăng ký storage dùng chung; **không** bind `ThrottlerGuard` làm
`APP_GUARD` toàn cục (sẽ áp lên mọi endpoint). Mỗi route cần chống spam tự gắn guard + `@Throttle()`:

```typescript
@Post('login')
@UseGuards(ThrottlerDirectIpGuard)          // đếm theo req.ip, KHÔNG tin header client tự gắn
@Throttle({ default: { limit: 30, ttl: 60_000 } })
login(...) {}
```

| Guard | Đếm theo | Dùng ở (22/12/2026) |
|---|---|---|
| `ThrottlerDirectIpGuard` (`common/guards/throttler-direct-ip.guard.ts`) | `req.ip` (qua `trust proxy: 1`) — trả 429 kèm `code: 'RATE_LIMITED'` + `retryAfterSeconds` | `POST /auth/login` 30/phút, `POST /auth/refresh` 60/phút, `GET /keep-alive` 20/phút |
| `ThrottlerBehindProxyGuard` (`common/guards/throttler-behind-proxy.guard.ts`) | header `x-az-client-ip` từ route BotID ở FE, CHỈ tin khi kèm `x-az-internal-secret` = `FIREWALL_BYPASS_SECRET` (`common/security/client-ip.ts`); fallback `req.ip` | `POST /auth/register` 5 lần/10 phút |
| `ReportsThrottlerGuard` (`modules/reports/reports-throttler.guard.ts`) | `user:<id>` (phải đứng SAU `JwtAuthGuard`) | `/reports/*`: 60/phút báo cáo tổng hợp, 120/phút danh sách/chi tiết khách |
| `ThrottlerGuard` gốc | `req.ip` | `POST /utms` 30/giờ, `POST /notification-broadcasts` 10/giờ |

Quy tắc:
- Route trình duyệt gọi THẲNG BE → `ThrottlerDirectIpGuard`. Chỉ route đi qua route trung gian ở FE mới đọc `x-az-client-ip`.
- API sau đăng nhập mà cả văn phòng dùng chung 1 IP NAT → đếm theo user (như `ReportsThrottlerGuard`), không theo IP.
- Storage throttler là **in-memory theo từng instance serverless**: đây chỉ là lớp chặn ứng dụng. Chặn bot/DDoS thật phải đặt
  thêm luật ở tầng edge (Vercel Firewall).
- Đăng nhập sai nhiều lần: khoá theo tài khoản bằng `reserveLoginAttempt()` (giữ chỗ lượt thử TRƯỚC bcrypt, 1 câu UPDATE
  nguyên tử — SECURITY-BF-01) + khoá theo IP lưu DB (`login-ip-block.service.ts`). Đừng quay lại kiểu "đọc khoá → so
  bcrypt → cộng bộ đếm" (bắn song song vượt ngưỡng).
- `/iclock/cdata` (ADMS máy chấm công, công khai): chỉ nhận IP trong `ZK_ADMS_ALLOWED_IPS` nếu biến này được đặt (`common/security/adms-source.ts`).

### 9. Common Mistakes to Avoid

❌ **NEVER:**
- Use `synchronize: true` in production
- Store passwords in plain text
- Skip DTO validation
- Return full error stack traces to client
- Hard delete records (use soft delete)
- Expose internal IDs in URLs without authorization check
- Use `SELECT *` in queries (specify columns)
- Forget to add indexes on foreign keys

✅ **ALWAYS:**
- Use DTOs for all inputs
- Implement proper error handling
- Write unit tests for services
- Use transactions for multi-table operations
- Chống race cho mọi bước "kiểm tra rồi ghi" và chống bấm 2 lần (mục 16)
- Log errors with context
- Validate user permissions before operations
- Use environment variables for config
- Document API with Swagger

### 10. TypeORM Gotchas & Edge Cases

🚨 **CRITICAL: BooleanTransformer with QueryBuilder**
When using a custom `BooleanTransformer` (e.g. mapping `true/false` to `1/0` for MySQL/SQLite), the Transformer is **NOT** automatically triggered inside `QueryBuilder.where()` bindings.

```typescript
// BAD: This will fail to filter or throw errors because QueryBuilder passes the JS boolean instead of 1/0.
const qb = this.repository.createQueryBuilder('user')
  .where('user.isActive = :active', { active: true }); 

// GOOD: Use Native .find() Object params (Transformers work perfectly here)
const users = await this.repository.find({
  where: { isActive: true } 
});

// ACCEPTABLE (If you MUST use QueryBuilder):
const qb = this.repository.createQueryBuilder('user')
  .where('user.isActive = :active', { active: 1 }); // Manually cast to integer 1 or 0
```

### 11. Performance Optimization

**Query Optimization:**
```typescript
// BAD: N+1 query problem
const customers = await repository.find();
for (const customer of customers) {
  const deposits = await depositsRepository.find({ customerId: customer.id });
}

// GOOD: Single query with JOIN
const customers = await repository.find({
  relations: ['deposits'],
});

// BETTER: Pagination + specific columns
const customers = await repository
  .createQueryBuilder('customer')
  .leftJoinAndSelect('customer.deposits', 'deposits')
  .select(['customer.id', 'customer.name', 'deposits.amount'])
  .skip(0)
  .take(20)
  .getMany();
```

**Caching Strategy:**

> Dự án KHÔNG cài `@nestjs/cache-manager`; ví dụ dưới chỉ là minh hoạ. Cache thật là cache in-memory tự viết trong
> `common/utils/` (vd `auth-user-cache.util.ts`, `session-alive-cache.util.ts`, `password-policy-cache.util.ts`) và
> ETag/Cache-Control qua interceptor — trên serverless mỗi instance giữ cache riêng, nhớ gọi hàm invalidate khi ghi
> (vd `invalidateAuthUser()` sau khi sửa user).

```typescript
// For rarely changing data (departments, brokers)
import { CacheModule } from '@nestjs/cache-manager';

@Module({
  imports: [
    CacheModule.register({
      ttl: 3600, // 1 hour
      max: 100, // max items in cache
    }),
  ],
})
export class DepartmentsModule {}
```

## Checklist Before Code Commit

- [ ] Code follows NestJS best practices
- [ ] All DTOs have validation decorators
- [ ] Services have error handling
- [ ] Controllers use proper HTTP status codes
- [ ] RBAC checks implemented where needed
- [ ] Unit tests written and passing
- [ ] Swagger documentation added
- [ ] No console.logs (use Logger instead)
- [ ] Environment variables used for config
- [ ] TypeScript types properly defined (no `any`)

## References
- [NestJS Documentation](https://docs.nestjs.com)
- [TypeORM Best Practices](https://typeorm.io)
- [AZWorkbase Project README](./README_AZWORKBASE_PROJECT.md)

---

### 12. CRM Sales Assignment & Security Logic (MANDATORY)

Follow these patterns when handling customer data sharing and assignment.

### 12.1. Primary vs Shared Ownership
- **Primary Sales:** Stored in `customer.salesUserId`. The one person responsible for the customer.
- **Shared Sales:** Stored in `customer_assignments` table. Multiple people who can assist.
- **Rule:** If a customer has no Primary Sales, the first person gán (assigned) becomes Primary. If they already have one, new persons are always added as Shared.

### 12.2. Secure Data Sharing (RBAC Expansion)
Non-admin users (Employee/Assistant) are allowed to share data **ONLY IF** they own it.
- **Can Share:** 
  1. The user is the `Primary Sales` of the customer.
  2. The user is the `Creator` of the customer record AND it is not yet assigned.
- **Cannot Share:** 
  1. The user is only a `Shared Sales`.
  2. The data belongs to someone else.

**Implementation in Service** (rút gọn từ `customers.service.ts` `bulkAssign`, theo `scope` chứ không theo tên role):
```typescript
const denyReason = (customer: Customer): string | null => {
  if (isAllScope) return null;                                   // scope 'all' (Admin luôn coi như all)
  if (isDepartmentScope) {                                       // chỉ khách thuộc phòng ban mình quản lý
    return customer.departmentId == null || !callerManagedDepartmentIds.includes(customer.departmentId) ? msg : null;
  }
  const isUnassignedCreator = customer.salesUserId === null && customer.createdById === callerId;
  const isPrimarySales = customer.salesUserId === callerId;
  return !isUnassignedCreator && !isPrimarySales ? msg : null;
};
```
- Kiểm quyền 2 lần: lần đầu trên dữ liệu đọc thường (báo lỗi sớm), lần hai TRONG transaction sau khi khoá các hàng
  `customers` bằng `lock: { mode: 'pessimistic_write' }` (theo thứ tự PK) — chống 2 người chia cùng khách cùng lúc tạo
  trùng phân công ACTIVE / ghi đè Sales chính (commit 2d6f74e, B1-02/B1-03). `customerIds` lặp phải được bỏ trùng trước.

### 12.3. Querying "Shareable" Data
The `/unassigned` list should include data the user can share to others.
- **Query Logic:** `(customer.salesUserId IS NULL) OR (customer.salesUserId = :userId)`.
- **Note:** theo `scope` của quyền (không theo tên role): scope `all` (hoặc role `admin`) thấy mọi khách chưa gán + của
  mình; scope `department` thấy khách chưa gán thuộc phòng ban mình quản lý + của mình; scope `own` chỉ thấy khách chưa
  gán do mình tạo + khách mình là Sales chính (`customers.service.ts` `getUnassigned`).

### 13. Audit Logging & Data Attribution (NEW)

🚨 **CRITICAL: TypeORM Relation Precedence in Update**
When updating an entity that has both an ID column (e.g., `updated_by_id`) and a Relation property (e.g., `updatedBy`), TypeORM's `.save()` method may prioritize the loaded relation object over the modified ID property. If the relation was already loaded in memory (e.g., via `findOne`), simply changing the ID might not persist the change.

**Correct Update Pattern:**
```typescript
// service.ts
async update(id: number, dto: any, userId: number) {
  const record = await this.recordRepository.findOne({ where: { id }, relations: ['updatedBy'] });
  
  // 1. Merge DTO (handles raw fields)
  this.recordRepository.merge(record, dto);
  
  // 2. EXPLICITLY set the relation object to ensure persistence
  // Use a partial object with just the ID
  record.updatedBy = { id: userId } as User;
  
  // 3. Save
  return await this.recordRepository.save(record);
}
```

**Standard Audit Logging Instrumentation:**
All critical CRUD operations MUST be logged via `AuditService`.
```typescript
await this.auditService.logAction(
  userId,
  'UPDATE_CUSTOMER', // Action type
  'customer',        // Table/Entity name
  record.id,         // Target record ID
  null,              // Old values (optional)
  record,            // New values
);
```

**Consistent API Aliasing:**
Always use aliases in `leftJoinAndSelect` that match the entity property name to ensure consistent object hydration and avoid frontend mapping errors.
```typescript
// ✅ Good
queryBuilder.leftJoinAndSelect('customer.updatedBy', 'updatedBy');

// ❌ Bad (might cause frontend to look for record.updater instead of record.updatedBy)
queryBuilder.leftJoinAndSelect('customer.updatedBy', 'updater');
```

---

### 14. Vercel Deployment & Public Assets Management (NEW)

Deploying NestJS to Vercel as a Serverless Function requires specific handling of Entry Points and Static Files.

### 14.1. Entry Point Configuration (vercel.json)
Always use the source `src/main.ts` as the entry point in `vercel.json` to allow Vercel's `@vercel/node` builder to handle the compilation correctly in an ephemeral environment.

```json
{
  "version": 2,
  "builds": [
    {
      "src": "src/main.ts",
      "use": "@vercel/node",
      "config": {
        "includeFiles": ["public/**/*", "dist/public/**/*"]
      }
    }
  ],
  "routes": [
    { "src": "/api/(.*)", "dest": "src/main.ts" },
    { "src": "/(.*)", "dest": "src/main.ts" }
  ]
}
```

> `vercel.json` thật còn khối `crons` (sync chấm công, quá hạn công việc, dọn lượt quét KPI, tin thị trường) và
> `maxLambdaSize`/`bundle`. Endpoint cron phải xác thực `CRON_SECRET` bằng so sánh hằng thời gian (helper dùng chung: `common/security/cron-secret.ts`; không so bằng `!==`).

### 14.2. Asset Bundling (nest-cli.json)
Configure NestJS to include the `public` folder in the build artifact (`dist`).

```json
{
  "compilerOptions": {
    "assets": [
      {
        "include": "../public/**/*",
        "outDir": "dist/public",
        "watchAssets": true
      }
    ]
  }
}
```

### 14.3. Robust Static Path Discovery (main.ts)
Vercel and Local environments have different current working directories relative to the compiled code. Use a dual-path discovery logic to ensure assets are found.

```typescript
async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  const cwd = process.cwd();
  const publicFromDirname = join(__dirname, '..', 'public');
  const publicFromCwd = join(cwd, 'public');

  let publicPath: string | null = null;
  if (fs.existsSync(publicFromDirname)) {
    publicPath = publicFromDirname;
  } else if (fs.existsSync(publicFromCwd)) {
    publicPath = publicFromCwd;
  }

  if (publicPath) {
    app.useStaticAssets(publicPath); // Register BEFORE setGlobalPrefix
    new Logger('Static').log(`Serving from: ${publicPath}`);
  }

  app.setGlobalPrefix('api');
  // ... rest of config
}
```

### 14.4. Swagger UI with External Access Token
To bypass manual login in Swagger UI when it's served on Vercel, use a custom script (`swagger-auth.js`) to read the token from `localStorage`.

```typescript
// backend/public/swagger-auth.js
(function() {
  // Logic to inject token from localStorage into Swagger UI
})();

// main.ts registration
SwaggerModule.setup('api/docs', app, document, {
  customJs: ['/swagger-auth.js'], // Served from public/ via useStaticAssets
});
```
---

### 15. Quy ước join User ở endpoint trả JSON (MANDATORY — Plan CPU 14C)

Entity `User` ~25 cột (email, phone, số dư phép, `lastLoginAt`, `employeeCode`, `zkDeviceUserId`...). `leftJoinAndSelect` User tải hết cột đó x mỗi quan hệ x mỗi dòng, **tăng CPU/RAM DB** và **lộ cột nhân sự ra response** dù FE chỉ đọc `name`.

**Quy tắc:**
- Endpoint trả JSON cho client: **CẤM** `leftJoinAndSelect(...User)` và `relations: [..User..]` / `find({ relations })` có User.
- Dùng `leftJoin` + `addSelect` chỉ các cột FE thật sự đọc (mặc định `id`, `name`; thêm `role` nếu FE hiện Tag role; `email` chỉ khi FE đọc):

```typescript
// ✅ Đúng
qb.leftJoin('task.primaryAssignee', 'primaryAssignee')
  .addSelect(['primaryAssignee.id', 'primaryAssignee.name']);

// ❌ Sai (tải cả entity User)
qb.leftJoinAndSelect('task.primaryAssignee', 'primaryAssignee');
```

- Tên alias join PHẢI khớp tên property entity (xem mục 13 "Consistent API Aliasing").
- Danh sách khách hàng dùng sẵn `LIST_USER_COLUMNS(alias)` (id, name, email, role) trong `customers.service.ts`.
- `find({ relations, select })` chỉ dùng khi khai **đủ** cột root cần (select chỉ có key quan hệ sẽ làm mất cột root). Ví dụ an toàn: `select: { id: true, taskId: true, createdAt: true, user: { id: true, name: true } }`.
- **Trước khi thu hẹp**: grep FE đọc field nào của User (`name`, `fullName`, `role`, `email`...) và đọc code BE phía sau (audit snapshot, notify) có dùng object User không. Thiếu field FE cần → thêm vào `select`, không bỏ join.
- Query có `skip/take` + join: **giữ nguyên cấu trúc phân trang**, chỉ đổi cột (xem comment BUG `ABS(DATEDIFF` trong `periodic-task-performance.service.ts`).
- Mỗi lần thu hẹp: giữ code cũ trong comment `[AGENT] OLD CODE`, thêm test khoá danh sách cột (mock QB cần có `leftJoin` + `addSelect`).
- Thao tác ghi chỉ cần `save()` vài cột: dùng bản nhẹ không join User (mẫu: `findForMutation()` ở `periodic-tasks.service.ts`).

**Không dùng `select: false` cho cột nhạy cảm của `User`** (email, phone, annual*, compensatory*...): quá nhiều nơi đang đọc (`users/me`, nghỉ phép, đăng nhập, profile FE) — chỉ làm khi đã lập bảng "ai đọc cột nào".

**Backlog chưa rà (còn `leftJoinAndSelect` User, ngoài Plan CPU 14):** `audit.service.ts`, `customers-export.service.ts`, `leave-requests*.service.ts`, `link-group-customers.service.ts`, `reports-customer-*.service.ts`, `utm-customers.service.ts`, `utms.service.ts`, `users.service.ts`, `periodic-task-customers.service.ts`. Khi động vào các file này hãy áp quy ước trên; một số chỗ có thể hợp lệ (dùng nội bộ, không trả JSON) — kiểm trước khi đổi.

---

### 16. Chống race condition & bấm 2 lần (MANDATORY — rút ra từ đợt rà soát 22/12/2026, commit 2d6f74e)

Serverless có nhiều instance, người dùng double-click, 2 quản lý thao tác cùng lúc: mọi chuỗi "đọc → kiểm tra → ghi"
ngoài transaction đều có thể bị 2 request cùng lọt qua. Chọn 1 trong các mẫu đã dùng trong code:

| Mẫu | Khi nào | Ví dụ trong code |
|---|---|---|
| **UPDATE có điều kiện + kiểm `affected`** | Chuyển trạng thái 1 bản ghi (chờ duyệt → duyệt/từ chối/huỷ) | `claimPendingTransition()` (`leave-requests.service.ts`, LR-RACE-01..05), `claimPendingRegistration()` (`users.service.ts`, A1-RACE). `affected = 0` → 409 "đã có người xử lý trước" |
| **Trừ/cộng số dư nguyên tử có điều kiện** | Số dư không được âm | `decrement({ id, annualLeaveBalance: MoreThanOrEqual(n) }, ...)` trong CÙNG transaction với bước chốt trạng thái (C-LEAVE-3) |
| **Transaction + `lock: { mode: 'pessimistic_write' }` rồi ĐỌC LẠI + kiểm lại** | Đếm "còn ai dùng" rồi xoá/chuyển; chia data; gộp | `CustomerStatusesService.remove` (B2-04), `LinkGroupsService.remove` / `LinkCategoriesService.remove` (B4-05/06), `CustomersService.bulkAssign` (B1-02/03), `RolesService` (chống khoá trang). Khoá nhiều dòng thì **theo thứ tự id tăng dần** để tránh deadlock (`UtmsService.merge`, B4-11) |
| **Chỉ UPDATE đúng cột request đổi** (không `save(entity)` cả bản đọc từ đầu request) | Sửa 1 phần bản ghi mà request khác có thể sửa cột khác | `TASK_WRITABLE_FIELDS` (`periodic-tasks/helpers/task-patch.helper.ts`, C-TASK-1), `CustomerStatusesService.update` (B2-03) |
| **Khoá lạc quan theo `updatedAt`** | 2 người cùng mở trình soạn | `UpdateGuideDto.expectedUpdatedAt` (`guides.service.ts`, N4): lệch → 409 |
| **Chống gửi lặp (double-submit)** | Không có idempotency key | Phiếu nạp/rút giống hệt của cùng người trong 10 giây → trả lại phiếu cũ (`customers/helpers/double-submit.guard.ts`: `lockCustomerRow()` + `DOUBLE_SUBMIT_WINDOW_SECONDS`); thông báo chung giống hệt trong 60 giây → trả lần gửi trước (`BROADCAST_DUPLICATE_WINDOW_SECONDS`) |
| **Dịch lỗi ràng buộc DB sang 4xx** | Lưới cuối khi 2 request vẫn cùng qua bước kiểm tra | `isDuplicateEntryError()` / `isRowReferencedError()` (`periodic-tasks/helpers/db-error.helper.ts`): `ER_DUP_ENTRY` → 409, vỡ FK khi xoá → 409/400. Không để lọt 500 |

Quy tắc thêm:
- Mảng id từ client phải bỏ trùng (`Array.from(new Set(ids))`) trước khi xử lý.
- FE có khoá nút khi đang gửi, nhưng BE vẫn phải tự chống — không tin FE.
- Mỗi lần sửa race: viết spec mô phỏng 2 request (xem `customers/customers-race.spec.ts`, `fanpage-kpi-ingest-concurrency.spec.ts`), giữ code cũ trong comment `[AGENT] OLD CODE`.

### 17. Lưu trữ file Backblaze B2 (presigned URL) — avatar & đính kèm nghỉ phép

Luồng: FE xin presign (`POST /uploads/avatar/presign`, `POST /leave-requests/attachments/presign`) → PUT thẳng lên B2 →
gửi `key` về BE để xác nhận (`PATCH /users/me/avatar`, `POST /leave-requests` với `attachmentKeys`). File không đi qua BE.

- **Key có hậu tố ngẫu nhiên** (commit 2d6f74e, S1/S2): `withUniqueSuffix()` trong `uploads/uploads.service.ts` thêm 8 ký tự
  hex trước phần mở rộng (vd `..._1a2b3c4d.png`). Key cũ "dễ đọc" thuần deterministic làm 2 lần presign ra cùng key → ghi
  đè ảnh của đơn khác / avatar đang dùng. Phần tên dễ đọc vẫn giữ để trang Dọn dẹp Media nhận dạng.
- **Key phải thuộc namespace của người gọi** (S8, C-LEAVE-1): chỉ nhận `avatars/{userId}/...` / `leave-attachments/{requesterId}/...`,
  chặn `..`; key đính kèm đã gắn với đơn khác → 400 (S9). Không bao giờ nhận object key tuỳ ý từ client.
- **Kiểm lại sau khi upload:** HEAD object để kiểm dung lượng (`assertUploadedSizeWithinLimit`) và Content-Type thật B2 đã lưu
  (presigned PUT không ràng buộc Content-Type, S3) — không phải JPEG/PNG/WEBP thì xoá object + 400.
- **Xoá object best-effort và bỏ qua key còn được bản ghi khác tham chiếu** (`deleteAttachmentObjects()` ở `leave-requests.service.ts`).
- Script thử presign: `npm run b2:test-presign`.
