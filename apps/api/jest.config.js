/** @type {import('jest').Config} */
module.exports = {
  rootDir: ".",
  testRegex: ".*\\.spec\\.ts$", roots: ["<rootDir>/src", "<rootDir>/test"],
  transform: { "^.+\\.ts$": ["ts-jest", { diagnostics: { ignoreCodes: [151001] } }] },
  moduleFileExtensions: ["js", "json", "ts"],
  testEnvironment: "node",
};
