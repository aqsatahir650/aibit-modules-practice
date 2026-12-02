module.exports = {
    auth: {
        name: 'Authentication',

        packages: {
            frontend: '@aqsatahir650/practice-auth-react@1.1.0',
            backend: '@aqsatahir650/practice-auth-node@1.1.0'
        },

        features: {
            login: {
                label: 'Login',
                required: true
            },

            signup: {
                label: 'Signup',
                required: false
            }
        }
    }
};