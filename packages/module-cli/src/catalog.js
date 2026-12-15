
const {
    loadModuleManifest
} = require('./manifest-loader');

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
            },

            'remember-me': {
                label: 'Remember Me',
                required: false
            }
        }
    },

    booking: {

        name: 'Booking System',

        packages: {
            frontend: '@aqsatahir650/practice-booking-react@1.0.0',
            backend: '@aqsatahir650/practice-booking-node@1.0.0'
        },

        loadManifest() {
            return loadModuleManifest('booking');
        }
    }
};
