import { useId, useState, type KeyboardEvent } from "react";
import type { HitRow } from "@ripple/shared";
import { formatIndustryCode } from "@ripple/shared";
import { searchIndustries } from "../lib/search";

export interface SearchFieldProps {
  /** Industries the user can find and pick. */
  hits: HitRow[];
  /** Current query, owned by the caller so the results list can filter on it. */
  value: string;
  onQueryChange(value: string): void;
  /** Picking an industry selects it in the app store (detail opens, graph reacts). */
  onSelect(id: string): void;
  label?: string;
  placeholder?: string;
}

/**
 * A full-width search box with a list of matching industries. Keyboard:
 * arrows move through the matches, Enter picks one, Esc closes the list.
 */
export function SearchField({
  hits,
  value,
  onQueryChange,
  onSelect,
  label = "Find an industry",
  placeholder = "Find an industry",
}: SearchFieldProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const matches = searchIndustries(hits, value);
  const showList = open && matches.length > 0;

  function choose(id: string): void {
    onSelect(id);
    onQueryChange("");
    setOpen(false);
    setActive(0);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!showList) setOpen(true);
      setActive((index) => Math.min(index + 1, Math.max(0, matches.length - 1)));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      const match = matches[active] ?? matches[0];
      if (match) {
        event.preventDefault();
        choose(match.industryId);
      }
      return;
    }
    if (event.key === "Escape") {
      if (showList) {
        event.preventDefault();
        setOpen(false);
      } else if (value !== "") {
        event.preventDefault();
        onQueryChange("");
      }
    }
  }

  return (
    <div className="search-field">
      <span className="search-icon" aria-hidden="true">
        <svg width="15" height="15" viewBox="0 0 15 15">
          <circle cx="6.5" cy="6.5" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 10l3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </span>
      <input
        className="search-input"
        type="search"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList ? `${listId}-${active}` : undefined}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          onQueryChange(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => value.trim() !== "" && setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {showList ? (
        <ul id={listId} className="search-results" role="listbox" aria-label="Industry matches">
          {matches.map((hit, index) => (
            <li
              key={hit.industryId}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={index === active ? "search-option active" : "search-option"}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(hit.industryId)}
            >
              <span className="search-option-name">
                {hit.countryName} · {hit.name}
              </span>
              <span className="search-option-code mono">{formatIndustryCode(hit.industryId)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}