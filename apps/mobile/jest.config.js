module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // BE-35: --runInBand yerine yarim cekirdekle paralel (suite'ler global durum paylasmaz)
  maxWorkers: '50%',
  testMatch: ['<rootDir>/src/**/__tests__/**/*.test.ts'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: {
    '^@flixy/shared$': '<rootDir>/../../packages/shared/src',
  },
  collectCoverageFrom: ['src/features/**/*.{ts,tsx}', '!**/*.d.ts', '!**/__tests__/**'],
  coverageThreshold: {
    global: { lines: 60, statements: 60, functions: 60, branches: 50 },
  },
};
