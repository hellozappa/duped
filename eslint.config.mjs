import obsidian from "eslint-plugin-obsidianmd";
import globals from "globals";
import { defineConfig } from "eslint/config";

export default defineConfig(
  {
    languageOptions: {
      globals: globals.browser,
      parserOptions: {
        projectService: { allowDefaultProject: ["manifest.json"] },
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: [".json"],
      },
    },
  },
  ...obsidian.configs.recommended,
  {
    // Duped honors its own Trash destination setting, independent of the vault setting.
    files: ["src/main.ts"],
    rules: { "obsidianmd/prefer-file-manager-trash-file": "off" },
  },
);
