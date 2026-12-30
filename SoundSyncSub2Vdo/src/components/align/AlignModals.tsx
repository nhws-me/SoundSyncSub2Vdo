import { useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  CheckCircle2,
  Circle,
  FileText,
  FolderOpen,
  Loader2,
  Plus,
  Trash2,
  WrapText,
  X,
} from "lucide-react";
import { useT } from "../../state/useT";
import { toast } from "../../state/toasts";
import { formatTranscriptLines } from "../../lib/align/align";
import {
  formatMediaApiChecklistHeader,
  type AlignProgressState,
} from "../../lib/align/progress";

interface AlignTranscriptModalProps {
  transcript: string;
  linesCount: number;
  running: boolean;
  onChangeTranscript: (text: string) => void;
  onClearTranscript: () => void;
  onClose: () => void;
}

export function AlignTranscriptModal({
  transcript,
  linesCount,
  running,
  onChangeTranscript,
  onClearTranscript,
  onClose,
}: AlignTranscriptModalProps) {
  const t = useT();
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 680, width: "min(680px, 92vw)" }}
      >
        <h2>
          <FileText size={16} /> {t("align.panelTitle")}{" "}
          <span
            className="muted"
            style={{ fontWeight: 400, fontSize: "var(--fs-md)" }}
          >
            ({t("align.linesCount", { count: linesCount })})
          </span>
          <span className="spacer" />
          <button
            type="button"
            className="icon-only"
            onClick={onClose}
            aria-label={t("alignPanel.close")}
          >
            <X size={14} />
          </button>
        </h2>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexWrap: "wrap",
            marginTop: 8,
          }}
        >
          <button
            type="button"
            disabled={running || transcript.trim().length === 0}
            onClick={() => {
              const formatted = formatTranscriptLines(transcript, 42);
              onChangeTranscript(formatted);
              toast.ok(
                t("alignPanel.autoWrapDone", {
                  lines: formatted ? formatted.split("\n").length : 0,
                }),
              );
            }}
            title={t("alignPanel.autoWrapHint")}
          >
            <WrapText size={13} /> {t("alignPanel.autoWrap")}
          </button>
          <button
            type="button"
            disabled={running || transcript.length === 0}
            onClick={() => {
              onClearTranscript();
              toast.info(t("alignPanel.cleared"));
            }}
            title={t("alignPanel.clearHint")}
          >
            <Trash2 size={13} /> {t("alignPanel.clear")}
          </button>
        </div>

        <textarea
          rows={12}
          value={transcript}
          onChange={(e) => onChangeTranscript(e.target.value)}
          disabled={running}
          placeholder={t("alignPanel.placeholder")}
          style={{
            width: "100%",
            minHeight: 220,
            fontSize: "var(--fs-md)",
            lineHeight: 1.5,
            resize: "vertical",
            marginTop: 10,
          }}
        />

        <div className="modal-actions" style={{ marginTop: 14 }}>
          <span className="spacer" />
          <button type="button" className="primary" onClick={onClose}>
            {t("alignPanel.close")}
          </button>
        </div>
      </div>
    </div>
  );
}

interface AlignSavedSrtModalProps {
  path: string;
  onClose: () => void;
}

export function AlignSavedSrtModal({ path, onClose }: AlignSavedSrtModalProps) {
  const t = useT();
  return (
    <div className="modal-backdrop">
      <div className="modal modal-narrow" onClick={(e) => e.stopPropagation()}>
        <h2>
          <CheckCircle2 size={18} style={{ color: "var(--ok)" }} />{" "}
          {t("align.completedTitle")}
        </h2>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            margin: "8px 0 14px",
            padding: "var(--space-3) var(--space-4)",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--border)",
            background: "var(--bg-raised)",
            fontSize: "var(--fs-md)",
          }}
        >
          <div>
            <strong>{t("align.fileLabel")}</strong> {path.split(/[\\/]/).pop()}
          </div>
          <div className="muted" style={{ wordBreak: "break-all" }}>
            <strong>{t("align.folderLabel")}</strong>{" "}
            {path.replace(/[\\/][^\\/]+$/, "")}
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" onClick={() => void revealItemInDir(path)}>
            <FolderOpen size={14} /> {t("align.openFolder")}
          </button>
          <span className="spacer" />
          <button type="button" className="primary" onClick={onClose}>
            {t("alignPanel.close")}
          </button>
        </div>
      </div>
    </div>
  );
}

interface AlignVocabModalProps {
  vocabList: string[];
  onSaveVocabList: (nextList: string[]) => void;
  onClose: () => void;
}

export function AlignVocabModal({
  vocabList,
  onSaveVocabList,
  onClose,
}: AlignVocabModalProps) {
  const t = useT();
  const [newVocabInput, setNewVocabInput] = useState("");
  const [wrongInput, setWrongInput] = useState("");
  const [rightInput, setRightInput] = useState("");

  const addVocabWords = () => {
    const incoming = newVocabInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (incoming.length === 0) return;
    onSaveVocabList([...vocabList, ...incoming]);
    setNewVocabInput("");
  };

  const addGlossaryRule = () => {
    const wrong = wrongInput.trim();
    const right = rightInput.trim();
    if (!wrong || !right) return;
    onSaveVocabList([...vocabList, `${wrong} => ${right}`]);
    setWrongInput("");
    setRightInput("");
  };

  return (
    <div className="modal-backdrop">
      <div
        className="modal modal-narrow"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 520 }}
      >
        <h2>
          <Plus size={16} />{" "}
          {t("alignPanel.vocabModalTitle", { count: vocabList.length })}
          <span className="spacer" />
          <button
            type="button"
            className="icon-only"
            onClick={onClose}
            aria-label={t("alignPanel.close")}
          >
            <X size={14} />
          </button>
        </h2>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            marginTop: 8,
            padding: "var(--space-2) var(--space-3)",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--border)",
            background: "var(--bg-raised)",
          }}
        >
          <span style={{ fontSize: "var(--fs-xs)", fontWeight: 600 }}>
            {t("alignPanel.vocabRuleTitle")}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input
              type="text"
              style={{ flex: 1, minWidth: 0 }}
              value={wrongInput}
              onChange={(e) => setWrongInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addGlossaryRule();
                }
              }}
              placeholder={t("alignPanel.vocabWrongPh")}
            />
            <span className="muted" aria-hidden="true">
              →
            </span>
            <input
              type="text"
              style={{ flex: 1, minWidth: 0 }}
              value={rightInput}
              onChange={(e) => setRightInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addGlossaryRule();
                }
              }}
              placeholder={t("alignPanel.vocabRightPh")}
            />
            <button
              type="button"
              className="primary"
              onClick={addGlossaryRule}
              disabled={!wrongInput.trim() || !rightInput.trim()}
            >
              <Plus size={14} /> {t("alignPanel.vocabAddRule")}
            </button>
          </div>
          <span
            className="muted"
            style={{ fontSize: "var(--fs-xs)", lineHeight: 1.4 }}
          >
            {t("alignPanel.vocabRuleExample")}
          </span>
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <input
            type="text"
            style={{ flex: 1 }}
            value={newVocabInput}
            onChange={(e) => setNewVocabInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addVocabWords();
              }
            }}
            placeholder={t("alignPanel.vocabPlaceholder")}
          />
          <button
            type="button"
            className="primary"
            onClick={addVocabWords}
            disabled={!newVocabInput.trim()}
          >
            <Plus size={14} /> {t("alignPanel.vocabAdd")}
          </button>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            marginTop: 12,
            maxHeight: 320,
            overflowY: "auto",
            paddingRight: 2,
          }}
        >
          {vocabList.length === 0 ? (
            <p
              className="muted"
              style={{
                textAlign: "center",
                padding: "var(--space-6) 0",
                fontSize: "var(--fs-md)",
              }}
            >
              {t("alignPanel.vocabEmpty")}
            </p>
          ) : (
            vocabList.map((word, idx) => (
              <div
                key={idx}
                style={{ display: "flex", alignItems: "center", gap: 8 }}
              >
                <span
                  className="muted"
                  style={{
                    width: 32,
                    textAlign: "right",
                    fontSize: "var(--fs-md)",
                    flexShrink: 0,
                  }}
                >
                  {idx + 1}.
                </span>
                <input
                  type="text"
                  style={{ flex: 1 }}
                  value={word}
                  onChange={(e) => {
                    const next = [...vocabList];
                    next[idx] = e.target.value;
                    onSaveVocabList(next);
                  }}
                />
                <button
                  type="button"
                  className="icon-only"
                  title={t("alignPanel.vocabDeleteHint")}
                  onClick={() => {
                    const next = vocabList.filter((_, i) => i !== idx);
                    onSaveVocabList(next);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="modal-actions" style={{ marginTop: 14 }}>
          <span className="spacer" />
          <button type="button" className="primary" onClick={onClose}>
            {t("alignPanel.close")}
          </button>
        </div>
      </div>
    </div>
  );
}

interface AlignInlineStatusProps {
  showApiKey: boolean;
  apiKey: string;
  running: boolean;
  progress: AlignProgressState | null;
  onChangeApiKey: (value: string) => void;
  onSubmitApiKey: () => void;
}

export function AlignInlineStatus({
  showApiKey,
  apiKey,
  running,
  progress,
  onChangeApiKey,
  onSubmitApiKey,
}: AlignInlineStatusProps) {
  const t = useT();
  if (!showApiKey && !(running && progress)) return null;
  return (
    <div className="dock-inline-status">
      {showApiKey && (
        <div className="align-api-key-row">
          <label>
            <span>{t("settings.apiKey")}</span>
            <input
              type="password"
              value={apiKey}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => onChangeApiKey(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && apiKey.trim()) {
                  onSubmitApiKey();
                }
              }}
              disabled={running}
            />
          </label>
          <button
            type="button"
            className="primary dock-cta-btn"
            disabled={running || apiKey.trim() === ""}
            onClick={onSubmitApiKey}
          >
            {t("align.transcribeApi")}
          </button>
        </div>
      )}

      {running && progress && (
        <div className="pct-progress-wrap">
          {progress.checklist && (
            <div className="align-checklist-header">
              <span>{formatMediaApiChecklistHeader(progress.checklist)}</span>
              <span className="align-checklist-pct">{progress.pct}%</span>
            </div>
          )}
          <div className="pct-progress-bar">
            <div
              className="pct-progress-fill"
              style={{ width: `${progress.pct}%` }}
            />
          </div>
          {progress.checklist ? (
            <ul className="align-checklist">
              {progress.checklist.steps.map((step) => (
                <li
                  key={step.step}
                  className={`align-checklist-item is-${step.status}`}
                >
                  {step.status === "done" ? (
                    <CheckCircle2 size={13} className="align-checklist-icon is-done" />
                  ) : step.status === "active" ? (
                    <Loader2 size={13} className="align-checklist-icon is-active spin" />
                  ) : (
                    <Circle size={13} className="align-checklist-icon is-pending" />
                  )}
                  <span>{step.label}</span>
                </li>
              ))}
            </ul>
          ) : (
            <span className="pct-progress-text">
              {progress.pct}% · {progress.label}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
