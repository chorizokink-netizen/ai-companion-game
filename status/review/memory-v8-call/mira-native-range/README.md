# Mira V8: verified native range transport
Diagnostic candidate targeting the WebKit native media process. The previous run
measured 65,470,464 bytes of growth for the iPhone SE profile. A verified,
short-lived same-origin HTTP range resource now owns each compressed video;
the player detaches the only video element and releases its lease on every
switch. The service worker serves only bytes that the client verified against
the source SHA-256, with a matching Content-Range; no run can pass the candidate
gate without observing this transport and 1080 × 1920 decoded dimensions.
The fixture is Mira 1 only, with the original authored V8 silent H.264 states
(and synthetic transcript/voice callbacks). It is not a native recorded-speech
release candidate. Release production remains blocked by missing native voiced
Mira assets and the need to reconcile the Mira-only main branch. The PSS limit
remains 30,000,000 bytes for a full 1,200-second gate; no resolution reduction,
source media change, or relaxed memory thresholds. Actual run figures and
unmodified screenshots must be archived only after the run completes.
