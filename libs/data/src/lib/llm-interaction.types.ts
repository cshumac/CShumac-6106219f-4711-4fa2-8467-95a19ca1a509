import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

const toIntOrUndefined = ({ value }: { value: unknown }): number | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isNaN(n) ? (value as never) : n;
};

const toBooleanOrUndefined = ({
  value,
}: {
  value: unknown;
}): boolean | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return value as never;
};

export interface LlmInteractionRecord {
  id: string;
  userId: string;
  route: string;
  requestSummary: string;
  responseSummary: string;
  canaryFlagged: boolean;
  latencyMs: number;
  createdAt: Date;
}

export class LlmInteractionQuery {
  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @Transform(toBooleanOrUndefined)
  @IsBoolean()
  canaryFlagged?: boolean;

  @IsOptional()
  @Transform(toIntOrUndefined)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @Transform(toIntOrUndefined)
  @IsInt()
  @Min(0)
  offset?: number;
}

export interface LlmInteractionPage {
  rows: LlmInteractionRecord[];
  total: number;
  limit: number;
  offset: number;
}
