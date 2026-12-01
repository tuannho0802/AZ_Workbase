import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';

/** Body `POST /periodic-tasks/:id/feedbacks`. */
export class CreatePeriodicTaskFeedbackDto {
  @ApiProperty({
    example: 'Clip 3 cần cắt bớt intro, phần còn lại OK.',
    description: 'Nội dung feedback (tối đa 2000 ký tự)',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsNotEmpty({ message: 'Nội dung feedback không được để trống' })
  @IsString({ message: 'Nội dung feedback phải là chuỗi' })
  @MaxLength(2000, { message: 'Feedback tối đa 2000 ký tự' })
  content: string;
}
