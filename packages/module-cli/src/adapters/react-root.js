/*
 * Shared helpers for wrapping Vite createRoot(...).render(...) trees.
 * Handles multiline JSX, trailing commas, optional semicolons, and StrictMode.
 */

function findMatchingParen(source, openIndex) {

    let depth = 0;
    let index = openIndex;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let inLineComment = false;
    let inBlockComment = false;

    while (index < source.length) {

        const char = source[index];
        const next = source[index + 1];

        if (inLineComment) {
            if (char === '\n') {
                inLineComment = false;
            }
            index += 1;
            continue;
        }

        if (inBlockComment) {
            if (char === '*' && next === '/') {
                inBlockComment = false;
                index += 2;
                continue;
            }
            index += 1;
            continue;
        }

        if (inSingle) {
            if (char === '\\') {
                index += 2;
                continue;
            }
            if (char === "'") {
                inSingle = false;
            }
            index += 1;
            continue;
        }

        if (inDouble) {
            if (char === '\\') {
                index += 2;
                continue;
            }
            if (char === '"') {
                inDouble = false;
            }
            index += 1;
            continue;
        }

        if (inTemplate) {
            if (char === '\\') {
                index += 2;
                continue;
            }
            if (char === '`') {
                inTemplate = false;
            }
            index += 1;
            continue;
        }

        if (char === '/' && next === '/') {
            inLineComment = true;
            index += 2;
            continue;
        }

        if (char === '/' && next === '*') {
            inBlockComment = true;
            index += 2;
            continue;
        }

        if (char === "'") {
            inSingle = true;
            index += 1;
            continue;
        }

        if (char === '"') {
            inDouble = true;
            index += 1;
            continue;
        }

        if (char === '`') {
            inTemplate = true;
            index += 1;
            continue;
        }

        if (char === '(') {
            depth += 1;
        } else if (char === ')') {
            depth -= 1;
            if (depth === 0) {
                return index;
            }
        }

        index += 1;
    }

    return -1;
}

function findCreateRootRenderArgument(source) {

    const createRootMatch = source.match(/createRoot\s*\(/);

    if (!createRootMatch) {
        return null;
    }

    const createRootOpen =
        createRootMatch.index +
        createRootMatch[0].length - 1;

    const createRootClose = findMatchingParen(
        source,
        createRootOpen
    );

    if (createRootClose < 0) {
        return null;
    }

    const afterCreateRoot = source
        .slice(createRootClose + 1)
        .match(/^\s*\.\s*render\s*\(/);

    if (!afterCreateRoot) {
        return null;
    }

    const openIndex =
        createRootClose + 1 + afterCreateRoot[0].length;

    const closeIndex = findMatchingParen(
        source,
        openIndex - 1
    );

    if (closeIndex < 0) {
        return null;
    }

    return {
        fullStart: createRootMatch.index,
        argStart: openIndex,
        argEnd: closeIndex,
        argument: source.slice(openIndex, closeIndex)
    };
}

function stripTrailingComma(argument) {
    return argument.replace(/,(\s*)$/, '$1');
}

function wrapJsxInsideStrictMode(argument, openTag, closeTag) {

    const trimmed = stripTrailingComma(argument).trim();

    if (new RegExp(`<${openTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s>]`).test(trimmed)) {
        return {
            wrapped: argument,
            alreadyWrapped: true
        };
    }

    const strictMode = trimmed.match(
        /^(\(\s*)?<StrictMode>([\s\S]*)<\/StrictMode>(\s*\))?$/
    );

    if (strictMode) {

        const inner = strictMode[2].trim();

        return {
            wrapped:
                '(\n    <StrictMode>\n' +
                `      <${openTag}>\n` +
                `        ${inner}\n` +
                `      </${closeTag}>\n` +
                '    </StrictMode>\n  )',
            alreadyWrapped: false
        };
    }

    const parenWrapped = trimmed.match(/^\(\s*([\s\S]*?)\s*\)$/);
    const core = parenWrapped ? parenWrapped[1].trim() : trimmed;

    if (/^<StrictMode>/.test(core)) {

        const innerMatch = core.match(
            /^<StrictMode>([\s\S]*)<\/StrictMode>$/
        );

        if (innerMatch) {

            const inner = innerMatch[1].trim();

            return {
                wrapped:
                    '(\n    <StrictMode>\n' +
                    `      <${openTag}>\n` +
                    `        ${inner}\n` +
                    `      </${closeTag}>\n` +
                    '    </StrictMode>\n  )',
                alreadyWrapped: false
            };
        }
    }

    return {
        wrapped:
            `(\n    <${openTag}>\n` +
            `      ${core}\n` +
            `    </${closeTag}>\n  )`,
        alreadyWrapped: false
    };
}

function ensureProviderImport(source, importStatement, providerName) {

    if (
        new RegExp(
            `import\\s*\\{[^}]*\\b${providerName}\\b[^}]*\\}`
        ).test(source) ||
        source.includes(importStatement.trim())
    ) {
        return {
            source,
            changed: false
        };
    }

    const { insertAfterLastImport } = require('./vite-auth-routing');
    return insertAfterLastImport(source, importStatement);
}

function wrapCreateRootWithProvider(
    source,
    {
        providerName,
        providerImportPath = null,
        importStatement = null,
        openTag = null,
        closeTag = null
    }
) {

    const tagOpen = openTag || providerName;
    const tagClose = closeTag || providerName;

    if (new RegExp(`<${tagOpen}[\\s>]`).test(source)) {
        return {
            source,
            changed: false,
            complete: true
        };
    }

    let updated = source;
    let changed = false;

    if (importStatement || providerImportPath) {

        const statement = importStatement ||
            `import { ${providerName} } from '${providerImportPath}';`;

        const imported = ensureProviderImport(
            updated,
            statement,
            providerName
        );

        updated = imported.source;
        changed = changed || imported.changed;
    }

    const render = findCreateRootRenderArgument(updated);

    if (!render) {
        return {
            source: updated,
            changed,
            complete: false,
            instructions: [
                `Wrap the React root with <${tagOpen}> manually.`
            ]
        };
    }

    const wrapped = wrapJsxInsideStrictMode(
        render.argument,
        tagOpen,
        tagClose
    );

    if (wrapped.alreadyWrapped) {
        return {
            source: updated,
            changed,
            complete: true
        };
    }

    updated =
        updated.slice(0, render.argStart) +
        wrapped.wrapped +
        updated.slice(render.argEnd);

    return {
        source: updated,
        changed: true,
        complete: true
    };
}

module.exports = {
    findMatchingParen,
    findCreateRootRenderArgument,
    stripTrailingComma,
    wrapJsxInsideStrictMode,
    wrapCreateRootWithProvider,
    ensureProviderImport
};
