import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
} from 'class-validator';

/**
 * "This number must be >= that other property on the same object."
 *
 * Why a custom class-validator constraint rather than a check in the
 * service: `targetRepsMin <= targetRepsMax` is a property-level rule on the
 * request body, and `POST /splits` can carry hundreds of those bodies nested
 * three levels deep. Validating it in the DTO means the global
 * `ValidationPipe` reports every bad rep range in the tree in one 400, with
 * the path to each (`days.0.exercises.2.targetRepsMax`), before any query
 * runs. A service check would have to re-walk the tree and would report only
 * the first failure.
 *
 * The one place a service check is still required is
 * `PATCH .../exercises/:entryId`, where the body may send only `targetRepsMin`
 * and the value it has to be compared against lives in the database. A DTO
 * cannot see the stored row, so `SplitsService.updateEntry` merges the body
 * over the existing entry and checks the range there. Both are needed; they
 * are not duplicates of each other.
 *
 * Spring Boot comparison: this is the equivalent of a custom
 * `ConstraintValidator` with a class-level `@Constraint` annotation, except
 * class-validator lets it hang off the single property it describes.
 */
export function AtLeast(
  otherProperty: string,
  options?: ValidationOptions,
): PropertyDecorator {
  return (target: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'atLeast',
      target: target.constructor,
      propertyName: propertyName as string,
      constraints: [otherProperty],
      options,
      validator: {
        validate(value: unknown, args: ValidationArguments): boolean {
          const [other] = args.constraints as [string];
          const compareTo = (args.object as Record<string, unknown>)[other];

          // Only this pair's ordering is this validator's business. If either
          // side is not a number, the @IsInt/@Min/@Max decorators on the two
          // properties have already produced their own errors, and adding a
          // confusing third one would not help.
          if (typeof value !== 'number' || typeof compareTo !== 'number') {
            return true;
          }

          return value >= compareTo;
        },
        defaultMessage(args: ValidationArguments): string {
          const [other] = args.constraints as [string];
          return `${args.property} must be greater than or equal to ${other}`;
        },
      },
    });
  };
}
