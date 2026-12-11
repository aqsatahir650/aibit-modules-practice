export function requireAuthentication(
    req,
    res,
    next
) {

    if (!req.user?.id) {

        return res.status(401).json({
            message: 'Authentication required'
        });
    }

    next();
}

export function requirePermission(permission) {

    if (
        typeof permission !== 'string' ||
        !permission.trim()
    ) {

        throw new Error(
            'A permission name is required'
        );
    }

    return function authorize(
        req,
        res,
        next
    ) {

        if (!req.user?.id) {

            return res.status(401).json({
                message: 'Authentication required'
            });
        }

        const permissions =
            req.user.permissions || [];

        if (
            !Array.isArray(permissions) ||
            !permissions.includes(permission)
        ) {

            return res.status(403).json({
                message: 'Permission denied'
            });
        }

        next();
    };
}