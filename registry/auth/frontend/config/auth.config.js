export const defaultAuthConfig = {
    apiUrl: '/auth',

    signupEnabled: true,
    rememberMeEnabled: false,
    rememberMeMaxAgeMs: 30 * 24 * 60 * 60 * 1000,

    logoUrl: '',
    backgroundUrl: '',

    loginPath: '/login',
    signupPath: '/register',
    redirectAfterLogin: '/',

    labels: {
        loginTitle: 'Login Page',
        registerTitle: 'Registration Page',
        loginSubtitle: 'Enter Login Details',
        registerSubtitle: 'Enter Your Details',
        username: 'Username',
        password: 'Password',
        confirmPassword: 'Confirm Password',
        rememberMe: 'Remember me',
        loginButton: 'Login',
        registerButton: 'Register'
    },

    theme: {
        background: '#111827',
        surface: 'rgba(31, 41, 55, 0.5)',
        primary: 'rgba(250, 204, 21, 0.5)',
        primaryHover: '#ca8a04',
        text: '#ffffff',
        mutedText: '#d1d5db',
        radius: '12px',
        inputRadius: '24px',
        fontFamily: 'Arial, Helvetica, sans-serif'
    }
};

export function resolveAuthConfig(overrides = {}) {
    return {
        ...defaultAuthConfig,
        ...overrides,

        labels: {
            ...defaultAuthConfig.labels,
            ...overrides.labels
        },

        theme: {
            ...defaultAuthConfig.theme,
            ...overrides.theme
        }
    };
}

export function authThemeToCssVariables(theme) {
    return {
        '--aibit-auth-background': theme.background,
        '--aibit-auth-surface': theme.surface,
        '--aibit-auth-primary': theme.primary,
        '--aibit-auth-primary-hover': theme.primaryHover,
        '--aibit-auth-text': theme.text,
        '--aibit-auth-muted-text': theme.mutedText,
        '--aibit-auth-radius': theme.radius,
        '--aibit-auth-input-radius': theme.inputRadius,
        '--aibit-auth-font-family': theme.fontFamily
    };
}
