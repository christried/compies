# Compibert is drawn flat for motion and in 3D for stills

The new figure (0.41, #1159) comes as a flat SVG rig and as a 3D model. We use both, by one rule: whatever moves, and every head on its own, is the flat drawing; a body or a bust that stands still is a picture rendered from the 3D model. The app icon is the one 3D head. The model never runs in the app: its face and legs are fixed, so it can neither run nor change its expression, and playing it would add three.js beside the app's two motion systems (ADR 0015).

Rejected: 3D everywhere, which would cost the running, the moods and the reactions; flat everywhere, which would leave the 3D figure to the app icon alone.

## Consequences

- The boot splash, the Award ceremony, the Lucky Wheel and the Battle replay stay flat, also as the still pose under Reduced motion or when GSAP does not load: a place shows one drawing, not one per device setting.
- The Share image holds both: the flat head beside the brand, the 3D figure beside the Winner.
- In the app a 3D picture carries neither the hard shadow of Hell nor the Sticker rim of Dunkel. The one exception is the figure on the Share image: it leaves the app as a picture of its own and keeps the hard shadow of the rest of the design, drawn into the file as delivered (Chris, 2026-12-23).
- A new pose of the 3D figure is a new render from the model in the design hand-off, not code.
