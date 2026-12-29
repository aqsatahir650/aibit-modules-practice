# Availability diagnostics (`includeDiagnostics`)

Additive extension to `GET /api/v1/appointments/availability`.

## Overlap rule

Half-open intervals **`[start, end)`** in minutes. Equal endpoints do **not** overlap  
(e.g. a visit ending `13:30` may book another starting `13:30`). Same rule as slot generation / create validation.

## Query flags (new)

| Param | Effect |
| --- | --- |
| `includeDiagnostics=1` | Response becomes `{ professionals, diagnostics, userBusy? }` |
| `suggestAlternatives=1` | With diagnostics + `salonId`, scan other active salon pros for `bestAlternative` |
| `includeUserBusy=1` | Existing; also subtracts customer busy from `slots` when authenticated |
| `salonId` | Intersects pro shift ∩ salon hours for slots + `effectiveStart` / `effectiveEnd` |

Without `includeDiagnostics`, response shape is unchanged (array, or `{ professionals, userBusy }`).

## Case 1 (hint ≤ 30 minutes)

User busy `13:30–16:30`, salon+selected pro close `17:00`, `durationMinutes=120`, afternoon lead past morning:

- `slots`: `[]`
- `emptyReason`: `INSUFFICIENT_REMAINING_DURATION`
- `maxBookableAfterUserBusyMinutes`: `30`
- `summary.hints.withSelectedProfessionalMaxMinutes`: `30`

## Case 2 (suggest longer-shift pro)

Same busy; salon close `18:00`; selected ends `17:00`; alt ends `18:00`:

- Selected after-busy max: `30`
- `bestAlternative.maxBookableAfterUserBusyMinutes`: `90`
- `hints.suggestChangeProfessional`: `true`
