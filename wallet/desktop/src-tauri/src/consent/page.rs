use youknow_wallet_approval::{Details, Summary};

/// No script, no picture, no font and no address outside: the window has nothing that could change what it says.
pub const CONTENT_SECURITY_POLICY: &str = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

pub const APPROVE: &str = "/approve";
pub const DECLINE: &str = "/decline";

/// Nothing needs escaping: a `Summary` holds only numbers, hexadecimal text and our own words.
pub fn consent_page(summary: &Summary, seconds_left: u64) -> String {
    let Summary {
        agent,
        network,
        market,
        buyer,
        entry,
        ..
    } = summary;
    let row = |name: &str, value: &str| format!("<dt>{name}</dt><dd>{value}</dd>");
    let address = |name: &str, value: &str| row(name, &format!("<code>{value}</code>"));
    let common = [
        row("Forecast", &format!("No. {entry}")),
        row("Network", network),
        address("Market", market),
    ]
    .concat();
    let (title, amount, facts, warning, approve) = match &summary.details {
        Details::Pay {
            round,
            seller,
            amount,
            maximum_loss,
            warning,
        } => (
            format!("{agent} wants to buy a forecast"),
            format!("<p class=amount>{amount}</p>"),
            [
                row("Most you can lose", maximum_loss),
                row("Round", &format!("No. {round}")),
                common,
                address("Seller", seller),
                address("Paid from", buyer),
            ]
            .concat(),
            warning,
            format!("Pay {amount}"),
        ),
        Details::Open { warning } => (
            format!("{agent} wants to read a forecast"),
            String::new(),
            [row("Read by", agent), common, address("Bought by", buyer)].concat(),
            warning,
            "Show the forecast".to_owned(),
        ),
    };
    format!(
        r#"<!doctype html>
<html lang="en"><meta charset="utf-8"><title>{title}</title>
<style>{STYLE} .time i {{ animation: left {seconds_left}s linear forwards }}</style>
<main>
<h1>{title}</h1>
{amount}
<p class="warning">{warning}</p>
<dl>{facts}</dl>
</main>
<footer>
<p>Answer within {seconds_left} seconds. Then this window closes, and nothing is signed.</p>
<div class="time"><i></i></div>
<nav><a href="{DECLINE}" autofocus>Decline</a><a class="approve" href="{APPROVE}">{approve}</a></nav>
</footer>
</html>"#
    )
}

/// The colors of `desktop/src/styles.css`.
const STYLE: &str = "
* { box-sizing: border-box }
html { font: 15px/1.45 system-ui, sans-serif; color: #17174a; background: #f4f7f6; user-select: none; cursor: default }
body { margin: 0; min-height: 100vh; display: flex; flex-direction: column }
main { flex: 1; padding: 24px 24px 8px }
h1 { margin: 0 0 12px; font: 600 23px/1.2 Rockwell, Georgia, serif }
.amount { margin: 0 0 12px; font: 600 34px/1.1 Rockwell, Georgia, serif }
.warning { margin: 0 0 16px; padding: 10px 12px; background: #fbe7cb }
dl { margin: 0; display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px }
dt { color: #4f5370 }
dd { margin: 0; min-width: 0 }
code { font: 13px/1.45 ui-monospace, Menlo, Consolas, monospace; overflow-wrap: anywhere; user-select: text }
footer { position: sticky; bottom: 0; padding: 12px 24px 20px; background: #f4f7f6; border-top: 1px solid #d3dbd9 }
footer p { margin: 0 0 8px; font-size: 13px; color: #4f5370 }
.time { height: 4px; margin-bottom: 14px; background: #d3dbd9 }
.time i { display: block; height: 100%; background: #2b34b5; transform-origin: left }
@keyframes left { to { transform: scaleX(0) } }
nav { display: flex; gap: 12px }
a { flex: 1; padding: 11px; border: 1px solid #17174a; border-radius: 6px; color: #17174a; background: #fff;
    text-align: center; text-decoration: none; font-weight: 600; -webkit-user-drag: none }
a.approve { color: #fff; background: #2b34b5; border-color: #2b34b5 }
a:focus-visible { outline: 3px solid #9cd9c3; outline-offset: 2px }
";

#[cfg(test)]
mod tests {
    use super::*;

    fn summary(details: Details) -> Summary {
        Summary {
            agent: "Codex",
            network: "Base Sepolia (test network)",
            market: format!("0x{}", "ab".repeat(20)),
            buyer: format!("0x{}", "b1".repeat(20)),
            entry: 7,
            deadline: 0,
            details,
        }
    }

    #[test]
    fn shows_the_whole_payment() {
        let page = consent_page(
            &summary(Details::Pay {
                round: 3,
                seller: format!("0x{}", "5e".repeat(20)),
                amount: "0.05 USDC".into(),
                maximum_loss: "0.05 USDC".into(),
                warning: "You can lose the whole amount.",
            }),
            62,
        );
        for text in [
            "Codex wants to buy a forecast",
            "<p class=amount>0.05 USDC</p>",
            "Most you can lose</dt><dd>0.05 USDC",
            "You can lose the whole amount.",
            "Base Sepolia (test network)",
            "No. 7",
            "No. 3",
            &"ab".repeat(20),
            &"b1".repeat(20),
            &"5e".repeat(20),
            "within 62 seconds",
            "Pay 0.05 USDC</a>",
        ] {
            assert!(page.contains(text), "{text}");
        }
        assert!(!page.contains("<script"));
    }

    #[test]
    fn an_opening_names_the_reader_and_no_price() {
        let page = consent_page(&summary(Details::Open { warning: "Free." }), 5);
        assert!(page.contains("Read by</dt><dd>Codex"));
        assert!(page.contains("Free."));
        assert!(!page.contains("USDC"));
    }
}
