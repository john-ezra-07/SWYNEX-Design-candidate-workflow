import React from "react";
import { SwitchIcon } from "./Icons.jsx";
import { ProgressStepper } from "./ProgressStepper.jsx";
import { StatusBadge } from "./StatusBadge.jsx";
import { TransitionActions } from "./TransitionActions.jsx";

export function ApplicationsTable({
  items,
  busyId,
  onOpenDetails,
  onTransition,
  onReassignReviewer,
}) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Application ID</th>
            <th>Applicant Role</th>
            <th>Submission Date</th>
            <th>Status</th>
            <th>Progress</th>
            <th>Reviewer Role</th>
            <th>Permitted Transitions</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {items.map((app) => (
            <tr key={app.application_id}>
              <td>
                <button
                  type="button"
                  className="table-id-link"
                  onClick={() => onOpenDetails(app.application_id)}
                >
                  {app.application_id}
                </button>
              </td>
              <td>
                <StatusBadge value={app.role} showDot={false} />
              </td>
              <td style={{ whiteSpace: "nowrap" }}>{app.submitted_date}</td>
              <td>
                <StatusBadge value={app.status} />
              </td>
              <td>
                <ProgressStepper status={app.status} progress={app.progress} />
              </td>
              <td>
                <div className="actions-row">
                  <StatusBadge value={app.reviewer_role} showDot={false} />
                  {onReassignReviewer && app.permitted_actions?.can_reassign_reviewer && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busyId === app.application_id}
                      onClick={() => onReassignReviewer(app)}
                      title="Switch reviewer_role between recruiter and viewer"
                    >
                      <SwitchIcon size={12} />
                      <span>Switch</span>
                    </button>
                  )}
                </div>
              </td>
              <td>
                <TransitionActions
                  application={app}
                  busyId={busyId}
                  onTransition={onTransition}
                  showEmptyLabel
                />
              </td>
              <td>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => onOpenDetails(app.application_id)}
                >
                  View Details
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
