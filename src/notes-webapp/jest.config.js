/** Tests live in src/common/test and src/notes/test, compiled by ts-jest with tsconfig.test.json (CommonJS, Jest's types). */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src/common/test', '<rootDir>/src/notes/test'],
  moduleFileExtensions: ['ts', 'js'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.test.json' }],
  },
};
