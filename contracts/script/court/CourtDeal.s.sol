// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {CourtCases} from "../../src/court/CourtCases.sol";
import {CourtMarket} from "../../src/court/CourtMarket.sol";
import {MockKlerosCourt} from "../../test/mocks/MockKlerosCourt.sol";
import {MockUSDC} from "../../test/mocks/MockUSDC.sol";

/// @dev Kleros V1 functions that move a case forward. Anyone may call them.
interface IKlerosSteps {
    function phase() external view returns (uint8);
    function disputesWithoutJurors() external view returns (uint256);
    function disputes(uint256 disputeId)
        external
        view
        returns (
            uint96 subcourtId,
            address arbitrated,
            uint256 choices,
            uint8 period,
            uint256 lastPeriodChange,
            uint256 drawsInRound,
            uint256 commitsInRound,
            bool ruled
        );
    function passPhase() external;
    function drawJurors(uint256 disputeId, uint256 iterations) external;
    function passPeriod(uint256 disputeId) external;
    function executeRuling(uint256 disputeId) external;
}

/// @title CourtDeal
/// @notice One deal of `CourtMarket`, step by step. Run through `deal.sh`, which supplies the variables.
/// @dev Every step checks its conditions in the simulation, so a bad step fails before anything is sent.
contract CourtDeal is Script {
    uint256 internal constant GNOSIS = 100;
    uint256 internal constant CHIADO = 10200;

    address internal constant GNOSIS_USDC = 0x2a22f9c3b484c3629090FeED35F17Ff8F88f76F0;
    address internal constant GNOSIS_COURT = 0x9C1dA9A04925bDfDedf0f6421bC7EEa8305F9002;
    /// @dev The court code this market was reviewed with. The court is an upgradeable proxy (ERC-1967).
    address internal constant GNOSIS_COURT_CODE = 0x87E1bfEB31Ac4FA857a08471847122ec338F3cF2;
    bytes32 internal constant IMPLEMENTATION_SLOT = 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;
    uint256 internal constant SUBCOURT = 21;
    uint256 internal constant JURORS = 3;
    uint256 internal constant MAX_PRICE = 2e6;
    uint64 internal constant WINDOW = 15 minutes;
    uint64 internal constant COURT_TIMEOUT = 3 days;

    /// @dev Practice court fee, small enough for a faucet balance.
    uint256 internal constant PRACTICE_FEE_PER_JUROR = 0.00001 ether;

    modifier supportedChain() {
        require(block.chainid == GNOSIS || block.chainid == CHIADO, "CourtDeal: Gnosis or Chiado only");
        _;
    }

    // ---------------------------------------------------------- Deployment

    /// @notice Chiado only: a test token and a practice court whose ruling we choose ourselves.
    function practice() external {
        require(block.chainid == CHIADO, "CourtDeal: the practice court is for Chiado only");
        (uint256 key, address seller) = _wallet("SELLER");
        address buyer = vm.envAddress("BUYER_ADDRESS");
        vm.startBroadcast(key);
        MockUSDC token = new MockUSDC();
        MockKlerosCourt court = new MockKlerosCourt();
        court.setFeePerJuror(PRACTICE_FEE_PER_JUROR);
        token.mint(seller, 20e6);
        token.mint(buyer, 20e6);
        vm.stopBroadcast();
        console.log("STATE USDC=%s", address(token));
        console.log("STATE COURT=%s", address(court));
    }

    function deploy() external supportedChain {
        bool live = block.chainid == GNOSIS;
        _requireKnownCourt();
        address token = live ? GNOSIS_USDC : vm.envAddress("USDC");
        address court = live ? GNOSIS_COURT : vm.envAddress("COURT");
        require(token.code.length != 0 && court.code.length != 0, "CourtDeal: no token or court at the address");
        require(IERC20Metadata(token).decimals() == 6, "CourtDeal: the token must have 6 decimals");
        (uint256 key,) = _wallet("SELLER");
        vm.startBroadcast(key);
        CourtMarket market = new CourtMarket(token, court, SUBCOURT, JURORS, MAX_PRICE, WINDOW, WINDOW, COURT_TIMEOUT);
        vm.stopBroadcast();
        console.log("court fee, wei: %s", market.courtFee());
        console.log("STATE MARKET=%s", address(market));
    }

    // ---------------------------------------------------------------- Deal

    /// @param closeIn Seconds until sales close.
    /// @param answerIn Seconds until the answer time.
    function offer(string calldata questionURI, uint256 price, uint64 closeIn, uint64 answerIn)
        external
        supportedChain
    {
        _requireKnownCourt();
        CourtMarket market = _market();
        (uint256 key, address seller) = _wallet("SELLER");
        bytes32 hash = _offerHash(market, seller);
        console.log("question: %s", questionURI);
        console.log("sales close, UTC: %s", _utc(block.timestamp + closeIn));
        console.log("answer from, UTC: %s (not earlier than the moment in the file)", _utc(block.timestamp + answerIn));
        uint256 reserve = _checkOfferFunds(market, seller, price);

        vm.startBroadcast(key);
        market.usdc().approve(address(market), _collateral(price));
        market.offer{value: reserve}(
            vm.envAddress("BUYER_ADDRESS"),
            questionURI,
            hash,
            price,
            uint64(block.timestamp) + closeIn,
            uint64(block.timestamp) + answerIn
        );
        vm.stopBroadcast();
    }

    function buy() external supportedChain {
        _requireKnownCourt();
        CourtMarket market = _market();
        uint256 id = _dealId(market);
        CourtMarket.Deal memory d = market.getDeal(id);
        (uint256 key, address buyer) = _wallet("BUYER");
        require(d.buyer == buyer, "CourtDeal: the offer names another buyer");
        require(market.usdc().balanceOf(buyer) >= d.price, "CourtDeal: the buyer needs more USDC");
        require(buyer.balance > market.courtFee(), "CourtDeal: the buyer needs more xDAI for a later dispute");
        console.log("deal %s, price in USDC units: %s", id, d.price);
        vm.startBroadcast(key);
        market.usdc().approve(address(market), d.price);
        market.buy(id);
        vm.stopBroadcast();
    }

    function answer(bool yes, string calldata evidenceURI) external supportedChain {
        _warnIfCourtChanged();
        CourtMarket market = _market();
        uint256 id = _dealId(market);
        (uint256 key,) = _wallet("SELLER");
        console.log("deal %s, answer yes: %s", id, yes);
        vm.broadcast(key);
        market.answer(id, uint16(vm.envUint("PROBABILITY")), vm.envBytes32("SALT"), yes, evidenceURI);
    }

    function dispute(string calldata evidenceURI) external supportedChain {
        _warnIfCourtChanged();
        CourtMarket market = _market();
        uint256 id = _dealId(market);
        uint256 fee = market.courtFee();
        (uint256 key,) = _wallet("BUYER");
        console.log("deal %s, court fee in wei: %s", id, fee);
        vm.broadcast(key);
        market.dispute{value: fee}(id, evidenceURI);
    }

    function cancel() external supportedChain {
        CourtMarket market = _market();
        uint256 id = _dealId(market);
        (uint256 key,) = _wallet("SELLER");
        console.log("cancel deal %s. The claim step then returns the deposits to the seller", id);
        vm.broadcast(key);
        market.cancel(id);
    }

    /// @notice Pays everything that is still due, or only the chosen side or coin.
    /// @param side `both`, `seller` or `buyer`.
    /// @param coin `both`, `usdc` or `xdai`. One coin alone helps when a side cannot receive the other.
    /// @param signer `SELLER` or `BUYER`: the wallet that sends the transactions. It does not change who is paid.
    function claim(string memory side, string memory coin, string memory signer) external supportedChain {
        _warnIfCourtChanged();
        CourtMarket market = _market();
        uint256 id = _dealId(market);
        CourtMarket.Deal memory d = market.getDeal(id);
        (bool ready, uint256 su, uint256 bu, uint256 sn, uint256 bn) = market.payouts(id);
        require(ready, "CourtDeal: the deal is not final yet");
        bool usdc = !_same(coin, "xdai");
        bool native = !_same(coin, "usdc");
        if (_same(side, "buyer")) (su, sn) = (0, 0);
        if (_same(side, "seller")) (bu, bn) = (0, 0);
        if (!usdc || d.sellerUsdcClaimed) su = 0;
        if (!usdc || d.buyerUsdcClaimed) bu = 0;
        if (!native || d.sellerNativeClaimed) sn = 0;
        if (!native || d.buyerNativeClaimed) bn = 0;
        require(su + bu + sn + bn != 0, "CourtDeal: nothing is left to pay");
        (uint256 key,) = _wallet(signer);
        vm.startBroadcast(key);
        if (su != 0) market.claimSellerUsdc(id);
        if (bu != 0) market.claimBuyerUsdc(id);
        if (sn != 0) market.claimSellerNative(id);
        if (bn != 0) market.claimBuyerNative(id);
        vm.stopBroadcast();
        console.log("deal %s", id);
        console.log("seller %s gets now: %s USDC units and %s wei", d.seller, su, sn);
        console.log("buyer %s gets now: %s USDC units and %s wei", d.buyer, bu, bn);
    }

    // --------------------------------------------------------------- Court

    /// @notice Chiado only: gives the ruling of the practice court.
    function practiceRuling(uint256 ruling) external {
        require(block.chainid == CHIADO, "CourtDeal: on Gnosis only the jurors decide");
        CourtMarket market = _market();
        uint256 disputeId = market.getCase(_openCase(market)).disputeId;
        MockKlerosCourt court = MockKlerosCourt(address(market.court()));
        (uint256 key,) = _wallet("BUYER");
        vm.broadcast(key);
        court.giveRuling(disputeId, ruling);
    }

    /// @notice Gnosis only: does the next court step that is possible now, if there is one.
    /// @dev The steps are usually made by a Kleros service. This is the fallback.
    function courtStep() external {
        require(block.chainid == GNOSIS, "CourtDeal: the real court is on Gnosis");
        CourtMarket market = _market();
        uint256 disputeId = market.getCase(_openCase(market)).disputeId;
        IKlerosSteps court = IKlerosSteps(address(market.court()));
        (uint256 key, address caller) = _wallet("BUYER");

        (,,, uint8 period,, uint256 draws,,) = court.disputes(disputeId);
        bool needsJurors = period == 0 && draws < JURORS;

        bytes[4] memory steps = [
            abi.encodeCall(court.executeRuling, (disputeId)),
            abi.encodeCall(court.passPeriod, (disputeId)),
            abi.encodeCall(court.drawJurors, (disputeId, 100)),
            abi.encodeCall(court.passPhase, ())
        ];
        string[4] memory names = ["executeRuling", "passPeriod", "drawJurors", "passPhase"];
        for (uint256 i; i < 4; ++i) {
            // Jurors before the phase: a phase that ends without our draw costs another cycle. When our seats
            // are taken, the phase of the court does not matter to this case.
            if (i >= 2 && !needsJurors) break;
            if (i == 2 && court.phase() != 2) continue;
            uint256 snapshot = vm.snapshotState();
            vm.prank(caller);
            (bool possible,) = address(court).call(steps[i]);
            vm.revertToState(snapshot);
            if (!possible) continue;
            console.log("court step: %s", names[i]);
            vm.broadcast(key);
            (bool ok,) = address(court).call(steps[i]);
            require(ok, "CourtDeal: the court step failed");
            return;
        }
        console.log("no court step is possible now");
    }

    // -------------------------------------------------------------- Upload

    /// @notice Signs a USDC transfer on Base that pays for one IPFS upload. Sends nothing.
    /// @dev EIP-3009 `TransferWithAuthorization` from the buyer's wallet, at most 0.02 USDC.
    function signUpload(address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce)
        external
        view
    {
        require(value <= 20_000, "CourtDeal: an upload costs too much");
        require(validBefore <= vm.unixTime() / 1000 + 1 hours, "CourtDeal: the payment is valid for too long");
        (uint256 key, address from) = _wallet("BUYER");
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("USD Coin"),
                keccak256("2"),
                uint256(8453),
                0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
            )
        );
        bytes32 message = keccak256(
            abi.encode(
                keccak256(
                    "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
                ),
                from,
                to,
                value,
                validAfter,
                validBefore,
                nonce
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, keccak256(abi.encodePacked(hex"1901", domain, message)));
        console.log("SIGNATURE %s", vm.toString(abi.encodePacked(r, s, v)));
    }

    // -------------------------------------------------------------- Status

    function status() external view supportedChain {
        address at = vm.envOr("MARKET", address(0));
        if (at == address(0)) {
            _logConfiguredWallets();
            console.log("market: not deployed");
            return;
        }
        CourtMarket market = _market();
        console.log("market: %s, deals: %s", at, market.dealCount());
        console.log("court fee, wei: %s", market.courtFee());
        uint256 id = _findDeal(market);
        if (id == 0) {
            _logConfiguredWallets();
            console.log("deal: none yet");
            return;
        }
        CourtMarket.Deal memory d = market.getDeal(id);
        require(d.status != CourtMarket.DealStatus.None, "CourtDeal: the deal is not found");
        string[6] memory names = ["None", "Offered", "Cancelled", "Sold", "Answered", "Disputed"];
        console.log("deal %s: %s, question %s", id, names[uint8(d.status)], d.questionURI);
        _logParticipant("seller", d.seller, vm.envAddress("SELLER_ADDRESS"));
        _logParticipant("buyer", d.buyer, vm.envAddress("BUYER_ADDRESS"));
        if (d.status == CourtMarket.DealStatus.Offered) {
            _logDeadline("sales close", d.salesClose);
        } else if (d.status == CourtMarket.DealStatus.Sold) {
            _logDeadline("answer from", d.answerTime);
            _logDeadline("answer before", uint256(d.answerTime) + market.revealWindow());
        } else if (d.status == CourtMarket.DealStatus.Answered) {
            console.log("answer yes: %s", d.answerYes);
            _logDeadline("dispute before", uint256(d.answeredAt) + market.disputeWindow());
        } else if (d.status == CourtMarket.DealStatus.Disputed) {
            console.log("answer yes: %s", d.answerYes);
            _logCase(market, id);
            _logDeadline("court timeout", uint256(d.disputedAt) + market.courtTimeout());
        }
        (bool ready, uint256 su, uint256 bu, uint256 sn, uint256 bn) = market.payouts(id);
        if (ready) {
            console.log("final. A zero amount is never paid.");
            console.log("  seller %s: %s USDC units, paid: %s", d.seller, su, d.sellerUsdcClaimed);
            console.log("  seller %s: %s wei, paid: %s", d.seller, sn, d.sellerNativeClaimed);
            console.log("  buyer %s: %s USDC units, paid: %s", d.buyer, bu, d.buyerUsdcClaimed);
            console.log("  buyer %s: %s wei, paid: %s", d.buyer, bn, d.buyerNativeClaimed);
        }
    }

    /// @notice Reverts unless this script works with the saved market.
    function requireMarket() external view supportedChain {
        _market();
    }

    /// @notice Reverts when a new offer would replace the salt of a deal that still needs it.
    function requireSaltFree() external view {
        if (vm.envOr("MARKET", address(0)) == address(0) || vm.envOr("SALT", bytes32(0)) == 0) return;
        CourtMarket market = _market();
        uint256 id = _saltDeal(market);
        if (id == 0) return;
        CourtMarket.Deal memory d = market.getDeal(id);
        (bool ready,,,,) = market.payouts(id);
        require(
            ready || d.status == CourtMarket.DealStatus.Answered || d.status == CourtMarket.DealStatus.Disputed,
            "CourtDeal: the current deal is not answered yet, finish or cancel it first"
        );
    }

    // ------------------------------------------------------------- Helpers

    function _courtChanged() private view returns (bool) {
        if (block.chainid != GNOSIS) return false;
        return address(uint160(uint256(vm.load(GNOSIS_COURT, IMPLEMENTATION_SLOT)))) != GNOSIS_COURT_CODE;
    }

    /// @dev An upgrade can change the fee and the rules, so nobody puts new money in until it is reviewed.
    function _requireKnownCourt() private view {
        require(!_courtChanged(), "CourtDeal: Kleros has upgraded the court, review it before new deals");
    }

    /// @dev Only a warning for the steps that have a deadline or return money.
    function _warnIfCourtChanged() private view {
        if (_courtChanged()) console.log("WARNING: Kleros has upgraded the court since it was reviewed");
    }

    function _market() private view returns (CourtMarket market) {
        market = CourtMarket(vm.envAddress("MARKET"));
        require(address(market).code.length != 0, "CourtDeal: no market at the address");
        require(
            _hasFunction(address(market), CourtMarket.claimBuyerNative.selector),
            "CourtDeal: the market is an earlier version, use the script from commit dffc409"
        );
        if (block.chainid == GNOSIS) {
            require(address(market.usdc()) == GNOSIS_USDC, "CourtDeal: the market has another token");
            require(address(market.court()) == GNOSIS_COURT, "CourtDeal: the market has another court");
        }
    }

    /// @dev Looks for the selector in the code: a contract compares the call with each selector it has.
    function _hasFunction(address target, bytes4 selector) private view returns (bool) {
        bytes memory code = target.code;
        for (uint256 i = 0x20; i + 4 <= code.length + 0x20; ++i) {
            bytes32 word;
            assembly ("memory-safe") {
                word := mload(add(code, i))
            }
            if (bytes4(word) == selector) return true;
        }
        return false;
    }

    /// @dev The key never leaves this process; it is only checked against the address it must belong to.
    function _wallet(string memory name) private view returns (uint256 key, address account) {
        key = vm.envUint(string.concat(name, "_PRIVATE_KEY"));
        account = vm.addr(key);
        require(account == vm.envAddress(string.concat(name, "_ADDRESS")), "CourtDeal: the key has another address");
    }

    function _dealId(CourtMarket market) private view returns (uint256 id) {
        id = _findDeal(market);
        require(id != 0, "CourtDeal: the deal is not found");
    }

    /// @dev `DEAL` selects an older deal. Without it the deal is found by the hash of the saved salt.
    function _findDeal(CourtMarket market) private view returns (uint256) {
        uint256 chosen = vm.envOr("DEAL", uint256(0));
        return chosen != 0 ? chosen : _saltDeal(market);
    }

    function _saltDeal(CourtMarket market) private view returns (uint256) {
        bytes32 salt = vm.envOr("SALT", bytes32(0));
        if (salt == 0) return 0;
        address seller = vm.envAddress("SELLER_ADDRESS");
        bytes32 hash = market.commitHashOf(seller, uint16(vm.envUint("PROBABILITY")), salt);
        for (uint256 id = market.dealCount(); id > 0; --id) {
            CourtMarket.Deal memory d = market.getDeal(id);
            if (d.seller == seller && d.commitHash == hash) return id;
        }
        return 0;
    }

    function _offerHash(CourtMarket market, address seller) private view returns (bytes32) {
        uint256 probability = vm.envUint("PROBABILITY");
        require(probability <= 10_000, "CourtDeal: the probability is above 10000");
        console.log("probability of Yes, basis points: %s", probability);
        return market.commitHashOf(seller, uint16(probability), vm.envBytes32("SALT"));
    }

    /// @return reserve The court reserve to send with the offer.
    function _checkOfferFunds(CourtMarket market, address seller, uint256 price)
        private
        view
        returns (uint256 reserve)
    {
        uint256 collateral = _collateral(price);
        reserve = market.courtFee();
        require(market.usdc().balanceOf(seller) >= collateral, "CourtDeal: the seller needs more USDC");
        require(seller.balance > reserve, "CourtDeal: the seller needs more xDAI");
        console.log("buyer: %s", vm.envAddress("BUYER_ADDRESS"));
        console.log("price, USDC units: %s", price);
        console.log("collateral, USDC units: %s", collateral);
        console.log("court reserve, wei:     %s", reserve);
    }

    function _collateral(uint256 price) private pure returns (uint256) {
        return price * 16 / 10;
    }

    function _openCase(CourtMarket market) private view returns (uint256 id) {
        id = _dealId(market);
        require(market.getCase(id).status == CourtCases.CaseStatus.Open, "CourtDeal: the case is not open");
    }

    function _logWallet(string memory name, address account) private view {
        console.log("%s %s: %s wei", name, account, account.balance);
        address token = block.chainid == GNOSIS ? GNOSIS_USDC : vm.envOr("USDC", address(0));
        if (token != address(0)) console.log("  USDC units: %s", IERC20(token).balanceOf(account));
    }

    function _logConfiguredWallets() private view {
        _logWallet("configured seller", vm.envAddress("SELLER_ADDRESS"));
        _logWallet("configured buyer", vm.envAddress("BUYER_ADDRESS"));
    }

    /// @dev The money of a deal belongs to its own participant, which the wallet file may no longer name.
    function _logParticipant(string memory role, address participant, address configured) private view {
        _logWallet(role, participant);
        if (configured != participant) {
            _logWallet(string.concat("not in this deal, configured ", role), configured);
        }
    }

    function _logCase(CourtMarket market, uint256 id) private view {
        CourtCases.Case memory c = market.getCase(id);
        console.log("court dispute %s", c.disputeId);
        if (c.status == CourtCases.CaseStatus.Ruled) {
            console.log("ruling: %s", c.ruling == 0 ? "refused" : c.ruling == 1 ? "Yes" : "No");
        } else if (block.chainid == GNOSIS) {
            IKlerosSteps court = IKlerosSteps(address(market.court()));
            (,,, uint8 period, uint256 changed,,,) = court.disputes(c.disputeId);
            string[5] memory periods = ["evidence", "commit", "vote", "appeal", "execution"];
            console.log(
                "court period: %s, for %s s, court phase %s", periods[period], block.timestamp - changed, court.phase()
            );
        }
    }

    function _same(string memory a, string memory b) private pure returns (bool) {
        return keccak256(bytes(a)) == keccak256(bytes(b));
    }

    /// @dev `YYYY-MM-DD hh:mm:ss`, by the days-to-civil algorithm.
    function _utc(uint256 time) private pure returns (string memory) {
        uint256 z = time / 1 days + 719468;
        uint256 dayOfEra = z % 146097;
        uint256 yearOfEra = (dayOfEra - dayOfEra / 1460 + dayOfEra / 36524 - dayOfEra / 146096) / 365;
        uint256 dayOfYear = dayOfEra - (365 * yearOfEra + yearOfEra / 4 - yearOfEra / 100);
        uint256 shifted = (5 * dayOfYear + 2) / 153;
        uint256 month = shifted < 10 ? shifted + 3 : shifted - 9;
        uint256 year = yearOfEra + z / 146097 * 400 + (month <= 2 ? 1 : 0);
        string memory date =
            string.concat(vm.toString(year), "-", _two(month), "-", _two(dayOfYear - (153 * shifted + 2) / 5 + 1));
        return
            string.concat(date, " ", _two(time / 1 hours % 24), ":", _two(time / 1 minutes % 60), ":", _two(time % 60));
    }

    function _two(uint256 value) private pure returns (string memory) {
        return string.concat(value < 10 ? "0" : "", vm.toString(value));
    }

    function _logDeadline(string memory name, uint256 at) private view {
        if (at > block.timestamp) console.log("%s: in %s s (unix %s)", name, at - block.timestamp, at);
        else console.log("%s: %s s ago (unix %s)", name, block.timestamp - at, at);
    }
}
