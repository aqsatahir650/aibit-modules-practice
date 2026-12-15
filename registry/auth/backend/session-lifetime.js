import {
    DEFAULT_SESSION_MAX_AGE,
    assertValidSessionMaxAge
} from '@aqsatahir650/practice-core-node';

export const MIN_REMEMBER_ME_MAX_AGE =
    24 * 60 * 60 * 1000;

export const MAX_REMEMBER_ME_MAX_AGE =
    90 * 24 * 60 * 60 * 1000;

export const DEFAULT_REMEMBER_ME_MAX_AGE =
    30 * 24 * 60 * 60 * 1000;

export function clampRememberMeMaxAge(value) {

    const numeric = Number(value);

    if (!Number.isSafeInteger(numeric)) {
        return DEFAULT_REMEMBER_ME_MAX_AGE;
    }

    return Math.min(
        MAX_REMEMBER_ME_MAX_AGE,
        Math.max(MIN_REMEMBER_ME_MAX_AGE, numeric)
    );
}

export function resolveLoginSessionMaxAge({
    rememberMeRequested = false,
    rememberMeEnabled = false,
    sessionMaxAge = DEFAULT_SESSION_MAX_AGE,
    rememberMeMaxAge = DEFAULT_REMEMBER_ME_MAX_AGE
} = {}) {

    const normal = assertValidSessionMaxAge(
        sessionMaxAge
    );

    if (
        !rememberMeEnabled ||
        rememberMeRequested !== true
    ) {
        return normal;
    }

    return assertValidSessionMaxAge(
        clampRememberMeMaxAge(rememberMeMaxAge)
    );
}

export function isRememberMeFeatureEnabled(
    features = {}
) {
    return features['remember-me'] === true ||
        features.rememberMe === true;
}
