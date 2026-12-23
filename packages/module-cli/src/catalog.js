
const {
    loadModuleManifest
} = require('./manifest-loader');

module.exports = {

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
