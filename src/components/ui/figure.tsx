import type { CSSProperties } from "react";

/**
 * An amount shown on till wheels. It animates the characters of a string the server already formatted, so it does
 * no arithmetic and always comes to rest on exactly the figure it was given.
 *
 * `fit` is the largest size in rem. Long figures shrink to stay on one line inside the nearest @container.
 * `room` is the length to size for, so that figures side by side can share the size of the longest.
 */
export function Figure({ value, className = "", fit, room = 0 }: { value: string; className?: string; fit?: number; room?: number }) {
  const point = value.search(/\.\d+$/);
  const characters = [...value];
  return (
    <span className={`figures inline-block whitespace-nowrap ${className}`} style={fit ? { fontSize: `min(${fit}rem, ${(155 / Math.max(room, characters.length)).toFixed(1)}cqi)` } : undefined}>
      <span className="sr-only">{value}</span>
      <span aria-hidden className="select-none">
        {characters.map((character, index) => {
          const small = point >= 0 && index >= point ? "opacity-60 text-[0.68em]" : "";
          // Counting from the right keeps each wheel in place when the figure gains a digit.
          const key = characters.length - index;
          if (!/\d/.test(character)) return <span key={key} className={small}>{character}</span>;
          return (
            <span key={key} className={`wheel ${small}`}>
              <span style={{ "--digit": character, "--at": index } as CSSProperties}>
                {Array.from({ length: 10 }, (_, digit) => <span key={digit}>{digit}</span>)}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
