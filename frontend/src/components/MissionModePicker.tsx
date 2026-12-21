import { useState } from "react";
import { ChevronDown, Flame, Focus, Sparkles } from "lucide-react";
import { MISSION_MOODS, type MissionMood } from "../lib/missionMessages";

type MissionModePickerProps = {
  onSelect: (phrase: string) => void;
  disabled?: boolean;
};

const MOOD_ICONS = {
  hype: Flame,
  focus: Focus,
  chill: Sparkles,
} satisfies Record<MissionMood, typeof Flame>;

export default function MissionModePicker({
  onSelect,
  disabled = false,
}: MissionModePickerProps) {
  const [open, setOpen] = useState(false);
  const [mood, setMood] = useState<MissionMood>("hype");
  const MoodIcon = MOOD_ICONS[mood];

  return (
    <div className="mission-mode">
      <button
        className="mission-mode-toggle"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        disabled={disabled}
      >
        <Sparkles size={15} />
        Mission mode
        <ChevronDown size={14} className={open ? "is-open" : ""} />
      </button>
      {open && (
        <div className="mission-mode-panel" role="group" aria-label="Mission mood messages">
          <div className="mission-mode-tabs" aria-label="Choose a mood">
            {(Object.keys(MISSION_MOODS) as MissionMood[]).map((key) => {
              const Icon = MOOD_ICONS[key];
              return (
                <button
                  type="button"
                  key={key}
                  className={mood === key ? "active" : ""}
                  onClick={() => setMood(key)}
                  aria-pressed={mood === key}
                >
                  <Icon size={13} /> {MISSION_MOODS[key].label}
                </button>
              );
            })}
          </div>
          <div className="mission-mode-phrases">
            {MISSION_MOODS[mood].phrases.map((phrase) => (
              <button type="button" key={phrase} onClick={() => onSelect(phrase)}>
                <MoodIcon size={13} />
                <span>{phrase}</span>
              </button>
            ))}
          </div>
          <p>Short team energy. Pick a line to add it to your message.</p>
        </div>
      )}
    </div>
  );
}
