/** Tests live in each app's test folder and in src/common/test, compiled by ts-jest with tsconfig.test.json (CommonJS, Jest's types). */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src/common/test', '<rootDir>/src/notes/test', '<rootDir>/src/tasks/test'],
  moduleFileExtensions: ['ts', 'js'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.test.json' }],
  },
};
