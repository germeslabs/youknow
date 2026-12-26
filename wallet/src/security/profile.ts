import type { ProfileKey } from "#/contracts/service";

/** Also the generation: a new set of credentials is another profile. */
export function isSameProfile(one: ProfileKey, other: ProfileKey): boolean {
  return (
    one.installationId === other.installationId &&
    one.profileId === other.profileId &&
    one.generation === other.generation
  );
}
