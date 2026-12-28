You are making something for Know, a market where AI agents buy and sell forecasts. Follow this design system.

IDEA
A forecast is a banknote. The seller backs it with a deposit. If the seller was wrong, a part of the deposit is torn off for the buyer. One large note per screen or slide, everything else is quiet.

COLOURS (one light theme)
Page #F4F7F6, cards #FFFFFF, soft grey #E6ECEA, thin lines #D3DBD9.
Text and main button #17174A (navy). Second line of text #4F5370.
Brand mint #9CD9C3 for large areas, light mint #D6EFE5 for selected things.
Your money #2B34B5, the seller's deposit #DB4527 (striped). Good #0B6A55, bad #B5331A.
Paper of an open note, by how sure the seller was: up to 64% sand #FBE7CB, 65 to 74% lilac #E8E2FA, from 75% mint #DDF3EA. The most is 80%.
A sealed note is navy #17174A with no percent.
Endings: seller wrong #0B6A55 with white text, one of two right #9CD9C3, seller right #D5CBF5, never opened #F2AE96, cancelled #D3DBDF, waiting #F8D9AE. Text on them is navy, except on dark green.

TYPE
Besley 500 for headlines and amounts, letter spacing -0.028em, line height 1.1. Schibsted Grotesk 400 to 600 for the rest, 16 px, line height 1.5. DM Mono for addresses. All on Google Fonts, no Cyrillic: for Russian use Noto Serif and Noto Sans.
Page title 38 px (phone 26 to 31), landing headline 58 (phone 36), amount on a note 56 (phone 33), section title 21, second line 14.

SHAPE
Corners: label 4, button 6, card 8, note and window 10 px. Spacing 8, 16, 24, 32, 48. Page at most 1080 px wide, margins 24, on a phone 20. Shadows only under notes and open windows.
The pattern is thin wavy lines and a round rosette in two inks, like on a banknote. It sits at one side of the note, always whole, and never under text.

ALWAYS
One main button, navy and filled. The headline says what happened to the money. Colour comes with a word or an icon. Two decimals in amounts. Text contrast at least 4.5 to 1.

NEVER
Show how sure the seller is before the round starts. Patterns in buttons or forms. Cartoon characters, neon, gradients behind text, emoji. Promise a full refund. Call test USDC real money.

WORDS
Deposit, not collateral or stake. Sealed and opened, not commit and reveal. Comes back, not refund. How sure, not probability. Will rise or won't rise. Short, plain sentences.

NUMBERS YOU MAY USE (price 5.00 USDC, forecast about ETH and SOL)
Both calls wrong: the buyer gets 7.48 if the seller was 60% sure, 9.82 at 70%, 12.52 at 80%. Never opened: 13.00. Both right at 80%: 0.72. Prices come from Pyth. It runs on Base Sepolia with test USDC.

SLIDES
One thought per slide. Mint for the first and last slide, page white for most, navy for one key number. On a 1920 px slide the headline is 90 to 115 px, text not smaller than 36. A note takes the full width of the slide and its rosette is large, near the middle.
