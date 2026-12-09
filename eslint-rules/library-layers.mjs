// Layer rule for the library feature (0008.123): domain and application never import infrastructure, Prisma,
// or a barrel (index). Relative, aliased and re-export forms are all covered by no-restricted-imports.
// Other features join this list one at a time, each with its own negative tests.
export const LIBRARY_LAYER_FILES = [
  "api/src/library/domain/**/*.ts",
  "api/src/library/application/**/*.ts",
];

export const libraryLayerRules = {
  "no-restricted-imports": [
    "error",
    {
      patterns: [
        {
          group: ["**/infrastructure", "**/infrastructure/**"],
          message: "library domain/application must not import infrastructure (0008.123)",
        },
        {
          group: ["@prisma/client", "@prisma/client/**", "**/prisma", "**/prisma/**"],
          message: "library domain/application must not import Prisma (0008.123)",
        },
        {
          group: ["**/index", "**/index.ts", "**/index.js"],
          message: "no barrel imports inside a feature (0008.123)",
        },
      ],
    },
  ],
};
