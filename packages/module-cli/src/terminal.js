function isInteractiveTerminal() {
    return Boolean(
        process.stdin.isTTY &&
        process.stdout.isTTY
    );
}

module.exports = {
    isInteractiveTerminal
};
