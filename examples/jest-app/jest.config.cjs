module.exports = {
  testMatch: ['<rootDir>/test/**/*.test.js'],
  collectCoverageFrom: ['src/**/*.js'],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov'],
  reporters: ['default', ['@diff-cov/jest', { base: 'HEAD', threshold: 90, failOnError: false }]],
}
