/**
 * @fileoverview Leaves out the fields of an object that have no value.
 * @module utils/given
 */

type Given<T> = { [K in keyof T]?: Exclude<T[K], undefined> };

/** The fields that have a value, for the optional parts of a type. */
export const given = <T extends object>(fields: T): Given<T> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Given<T>;
