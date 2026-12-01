import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  LastPerformanceQueryDto,
  MAX_LAST_PERFORMANCE_IDS,
} from './last-performance-query.dto';

/**
 * The 400s of the batch endpoint, tested at the DTO rather than over HTTP:
 * this is exactly the work the global ValidationPipe does, so validating the
 * instance directly is the same check without a server.
 */
function parse(exerciseIds: unknown) {
  const dto = plainToInstance(LastPerformanceQueryDto, { exerciseIds });
  return { dto, errors: validateSync(dto) };
}

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

function manyIds(count: number): string {
  return Array.from(
    { length: count },
    (_, index) =>
      `111111${index.toString(16).padStart(2, '0')}-1111-4111-8111-111111111111`,
  ).join(',');
}

describe('LastPerformanceQueryDto', () => {
  it('splits a comma-separated list into ids', () => {
    const { dto, errors } = parse(`${ID},${OTHER}`);

    expect(errors).toHaveLength(0);
    expect(dto.exerciseIds).toEqual([ID, OTHER]);
  });

  it('tolerates whitespace around the commas', () => {
    const { dto, errors } = parse(` ${ID} , ${OTHER} `);

    expect(errors).toHaveLength(0);
    expect(dto.exerciseIds).toEqual([ID, OTHER]);
  });

  it('accepts a single id', () => {
    expect(parse(ID).errors).toHaveLength(0);
  });

  it('rejects an empty list', () => {
    expect(parse('').errors.length).toBeGreaterThan(0);
  });

  it('rejects a missing parameter', () => {
    expect(parse(undefined).errors.length).toBeGreaterThan(0);
  });

  it('rejects anything that is not a UUID', () => {
    expect(parse(`${ID},nope`).errors.length).toBeGreaterThan(0);
  });

  it('rejects duplicates rather than silently collapsing them', () => {
    const { errors } = parse(`${ID},${ID}`);

    expect(errors.length).toBeGreaterThan(0);
  });

  it(`accepts exactly ${MAX_LAST_PERFORMANCE_IDS} ids`, () => {
    expect(parse(manyIds(MAX_LAST_PERFORMANCE_IDS)).errors).toHaveLength(0);
  });

  it('rejects one id too many', () => {
    const { errors } = parse(manyIds(MAX_LAST_PERFORMANCE_IDS + 1));

    expect(errors.length).toBeGreaterThan(0);
  });
});
