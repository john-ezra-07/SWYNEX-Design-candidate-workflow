import React from "react";

export function ProgressStepper({ status, progress }) {
  const step = progress?.step || (status === "closed" ? 3 : status === "open" ? 2 : 1);
  const label = progress?.label || status;

  return (
    <div className="stepper" aria-label={`Application progress: ${label} (${step} of 3)`}>
      <div className="stepper-segments" aria-hidden="true">
        {[1, 2, 3].map((idx) => (
          <div
            key={idx}
            className={`stepper-seg ${idx <= step ? `active ${status}` : ""}`}
          />
        ))}
      </div>
      <div className="stepper-labels">
        <span>{label}</span>
        <span>{step}/3</span>
      </div>
    </div>
  );
}
