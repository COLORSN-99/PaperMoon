import React, { useEffect, useRef } from "react";
import { Terminal, Trash2, ChevronDown, ChevronUp } from "lucide-react";
import type { EngineLogEntry } from "../types";

interface LogConsoleDrawerProps {
  logs: EngineLogEntry[];
  expanded: boolean;
  running: boolean;
  stepText: string;
  onToggleExpand: () => void;
  onClear: () => void;
}

export const LogConsoleDrawer: React.FC<LogConsoleDrawerProps> = ({
  logs,
  expanded,
  running,
  stepText,
  onToggleExpand,
  onClear,
}) => {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (expanded) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs.length, expanded]);

  return (
    <footer
      className={`border-t transition-[height] duration-150 shrink-0 flex flex-col ${
        expanded ? "h-48" : "h-9"
      }`}
      style={{
        backgroundColor: "var(--hermes-console)",
        borderColor: "var(--hermes-console-border)",
        color: "var(--hermes-console-text)",
      }}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={onToggleExpand}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggleExpand();
          }
        }}
        className="h-9 px-6 flex items-center justify-between text-xs cursor-pointer transition-colors shrink-0 hover:bg-[var(--hermes-console-hover)]"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span
            aria-hidden="true"
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{
              backgroundColor: running ? "var(--hermes-signal)" : "#809bff",
            }}
          />
          <Terminal
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: "var(--hermes-console-secondary)" }}
            strokeWidth={1.6}
          />
          <span className="font-mono text-[11px] uppercase tracking-[0.1em] font-semibold shrink-0">
            TERMINAL · 运行日志
          </span>
          <span
            className="text-[11px] font-mono hermes-tabular shrink-0"
            style={{ color: "var(--hermes-console-secondary)" }}
          >
            [{logs.length}]
          </span>
          <span
            className="truncate text-[11px] font-mono"
            style={{ color: "var(--hermes-console-secondary)" }}
          >
            {stepText}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
            }}
            className="flex items-center gap-1 px-2 py-0.5 rounded-[2px] text-[11px] font-mono transition-colors cursor-pointer hover:bg-[var(--hermes-console-hover)]"
            style={{ color: "var(--hermes-console-secondary)" }}
          >
            <Trash2 className="w-3 h-3" strokeWidth={1.6} />
            CLEAR
          </button>
          {expanded ? (
            <ChevronDown
              className="w-3.5 h-3.5"
              style={{ color: "var(--hermes-console-secondary)" }}
              strokeWidth={1.6}
            />
          ) : (
            <ChevronUp
              className="w-3.5 h-3.5"
              style={{ color: "var(--hermes-console-secondary)" }}
              strokeWidth={1.6}
            />
          )}
        </div>
      </div>

      {expanded && (
        <div
          className="flex-1 overflow-y-auto px-6 py-2.5 font-mono text-[11px] space-y-1 border-t"
          style={{ borderColor: "var(--hermes-console-border)" }}
        >
          {logs.length === 0 ? (
            <div
              className="py-5 text-center font-sans text-xs"
              style={{ color: "var(--hermes-console-secondary)" }}
            >
              暂无运行日志，连接设备或启动任务后将实时记录流水
            </div>
          ) : (
            logs.map((entry) => {
              const lvlStyle =
                entry.level === "ERROR"
                  ? { color: "#ff8787" }
                  : entry.level === "WARN"
                  ? { color: "#f2c66d" }
                  : entry.level === "MATCH"
                  ? { color: "#6be0ab" }
                  : entry.level === "ACTION"
                  ? { color: "var(--hermes-signal)" }
                  : { color: "#9da4d6" };
              return (
                <div
                  key={entry.id}
                  className="flex items-start gap-2.5 leading-5 hermes-tabular"
                >
                  <span
                    className="shrink-0"
                    style={{ color: "var(--hermes-console-muted)" }}
                  >
                    {entry.timestamp}
                  </span>
                  <span
                    className="font-semibold w-14 shrink-0"
                    style={lvlStyle}
                  >
                    {entry.level}
                  </span>
                  <span
                    className="w-20 shrink-0 truncate"
                    style={{ color: "#809bff" }}
                  >
                    {entry.module}
                  </span>
                  <span
                    className="break-all"
                    style={{ color: "var(--hermes-console-text)" }}
                  >
                    {entry.message}
                  </span>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>
      )}
    </footer>
  );
};
