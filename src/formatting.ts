const TOOL_ICONS: Record<string, string> = {
    read_file: "📖",
    edit_file: "✏️",
    replace_string_in_file: "✏️",
    create_file: "📝",
    run_command: "🖥️",
    shell: "🖥️",
    bash: "🖥️",
    search: "🔍",
    grep_search: "🔍",
    file_search: "🔍",
    semantic_search: "🔍",
    list_dir: "📁",
    view: "👁️",
};

const HIDDEN_TOOLS = new Set(["report_intent"]);

export function isToolHidden(toolName: string): boolean {
    return HIDDEN_TOOLS.has(toolName);
}

export function getToolIcon(toolName: string): string {
    if (toolName.startsWith("mcp_")) return "🔧";
    return TOOL_ICONS[toolName] ?? "⚙️";
}

/** Returns a brief summary string for use inside <summary> (no code blocks). */
function formatToolSummary(toolName: string, args: unknown): string {
    if (!args || typeof args !== "object") return "";
    const a = args as Record<string, unknown>;

    switch (toolName) {
        case "read_file":
        case "edit_file":
        case "replace_string_in_file":
        case "create_file":
            return a.filePath ? `: ${shortenPath(String(a.filePath))}` : "";
        case "run_command":
        case "shell":
        case "bash":
            return a.command ? `: ${String(a.command).slice(0, 80)}` : "";
        case "grep_search":
        case "search":
            return a.query ? `: ${String(a.query)}` : "";
        case "list_dir":
            return a.path ? `: ${shortenPath(String(a.path))}` : "";
        default:
            return "";
    }
}

/**
 * Emit a complete collapsible <details> block for a finished tool call.
 * The entire block is in one chunk so HTML stays well-formed.
 */
export function formatToolComplete(toolName: string, args: unknown, result: unknown): string {
    const icon = getToolIcon(toolName);
    const summary = formatToolSummary(toolName, args);
    const text = typeof result === "string" ? result : JSON.stringify(result, null, 2);
    const maxLen = 800;
    const truncated = text.length > maxLen ? text.slice(0, maxLen) + "\n..." : text;

    return `\n\n<details>\n<summary>${icon} ${toolName}${summary}</summary>\n\n\`\`\`\n${truncated}\n\`\`\`\n\n</details>\n\n`;
}

function shortenPath(path: string): string {
    const parts = path.split("/");
    if (parts.length <= 3) return path;
    return ".../" + parts.slice(-3).join("/");
}
