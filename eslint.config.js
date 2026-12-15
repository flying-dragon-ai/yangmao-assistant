import js from '@eslint/js'
import ts from 'typescript-eslint'
export default ts.config({ ignores: ['dist/**','release/**','.local/**'] },js.configs.recommended, ...ts.configs.recommended, {files:['**/*.mjs'],languageOptions:{globals:{process:'readonly',console:'readonly',fetch:'readonly',document:'readonly',innerWidth:'readonly'}}}, {rules:{'@typescript-eslint/no-unused-vars':['error',{argsIgnorePattern:'^_'}]}})
