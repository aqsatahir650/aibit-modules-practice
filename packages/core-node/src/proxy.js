export function configureTrustedProxy(
    app,
    {
        production =
            process.env.NODE_ENV === 'production',
        trustProxy = process.env.TRUST_PROXY
    } = {}
) {

    if (!app || typeof app.set !== 'function') {
        throw new Error(
            'An Express application is required'
        );
    }

    if (!production) {
        return {
            enabled: false,
            value: false
        };
    }

    let value = 1;

    if (
        typeof trustProxy === 'string' &&
        trustProxy.trim()
    ) {

        const trimmed = trustProxy.trim();

        if (trimmed === 'true') {
            value = true;
        } else if (trimmed === 'false') {
            value = false;
        } else if (/^\d+$/.test(trimmed)) {
            value = Number(trimmed);
        } else {
            value = trimmed;
        }
    }

    app.set('trust proxy', value);

    return {
        enabled: Boolean(value),
        value
    };
}
