# Design

## Direction
- **Product.** A local trainer that gets one developer ready for JavaScript interviews.
- **Character.** Cinematic, weathered, focused.
- **World.** The signed-in character's own: its colours and an original landscape.
- **Moments.** Character select, boss intro, level up, the result grade. During a quest the menus disappear.
- **Signature.** The character card (inner frame, weapon in the corner) and the letter grade.

## Worlds (src/worlds.css, src/components/Scene.jsx)
| Character | World | Accent |
|---|---|---|
| Kratos | Norse winter | blood red |
| Lara | torchlit jungle tomb | amber |
| Geralt | moonlit forest | dark red and steel |
| Aloy | sunset mesas | orange and blue light |
| Master Chief | deep space | visor gold |
| Ellie | overgrown city | rust and moss |

The colours are our reading of each setting, not official brand values, and no game artwork is used.

## Motion
Nothing snaps: hover, focus, press, selection and reveals all ease (160ms feedback, 280ms reveals,
`cubic-bezier(.23, 1, .32, 1)`). CSS handles hover and focus; Motion (`motion/react`) handles screen changes,
the gliding selection and card flips. No endless floating. Reduced motion keeps colour fades and drops movement.

## Do
- One primary action per screen, in the world's accent.
- Buttons with a pressable lip; cards only for things that are cards.
- Bricolage Grotesque for display, Nunito for text, JetBrains Mono for code.

## Don't
- No purple or violet, no gradient text, no glow, no drifting particles or blobs, no pastels.
- No emoji as icons.
- Do not judge alignment by eye: measure edges, heights and gaps.
