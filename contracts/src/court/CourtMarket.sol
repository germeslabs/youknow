// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ForecastScore} from "../libraries/ForecastScore.sol";
import {CourtCases} from "./CourtCases.sol";
import {IKlerosCourt} from "./IKlerosCourt.sol";

/// @title CourtMarket
/// @notice Sells forecasts on yes-or-no questions that no price oracle can answer. The seller states the
/// answer, the buyer can dispute it, and then a Kleros court decides who gets the money.
/// @dev Rules: docs/specs/court-market.md. The contract has no owner, no pause and no upgrade.
/// The deal id is also the case id, the metaevidence id and the evidence group.
contract CourtMarket is CourtCases, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum DealStatus {
        None,
        Offered,
        Cancelled,
        Sold,
        Answered,
        Disputed
    }

    struct Deal {
        address seller;
        address buyer;
        DealStatus status;
        bool sellerUsdcClaimed;
        bool sellerNativeClaimed;
        bool buyerUsdcClaimed;
        bool buyerNativeClaimed;
        bool answerYes;
        uint16 probability;
        uint64 salesClose;
        uint64 answerTime;
        uint64 answeredAt;
        uint64 disputedAt;
        uint128 price;
        uint256 courtReserve;
        uint256 courtFeePaid;
        bytes32 commitHash;
        string questionURI;
        string answerEvidenceURI;
    }

    /// @dev Final state of a deal, one per row of the table in section 5 of the specification.
    enum Outcome {
        NotFinal,
        Cancelled,
        NoAnswer,
        AnswerStands,
        AnswerOverturned,
        Refunded
    }

    /// @notice The price is a multiple of this many base units, so that the collateral is a whole number.
    uint256 public constant PRICE_STEP = 5;

    /// @notice Longest time between an offer and its answer time.
    uint256 public constant MAX_LEAD = 30 days;

    /// @notice Highest probability of Yes, in basis points.
    uint16 public constant MAX_BPS = 10_000;

    uint256 private constant RULING_YES = 1;
    uint256 private constant RULING_NO = 2;

    /// @notice Payment and collateral token.
    IERC20 public immutable usdc;
    uint256 public immutable maxPrice;
    /// @notice Seconds after the answer time in which the seller must answer.
    uint64 public immutable revealWindow;
    /// @notice Seconds after the answer in which the buyer can dispute it.
    uint64 public immutable disputeWindow;
    /// @notice Seconds after the dispute in which a ruling counts.
    uint64 public immutable courtTimeout;

    /// @notice Number of deals. Deal ids start at 1.
    uint256 public dealCount;

    mapping(uint256 dealId => Deal) private _deals;

    event Offered(
        uint256 indexed dealId,
        address indexed seller,
        address indexed buyer,
        string questionURI,
        bytes32 commitHash,
        uint256 price,
        uint256 courtReserve,
        uint64 salesClose,
        uint64 answerTime
    );
    event Cancelled(uint256 indexed dealId);
    event Bought(uint256 indexed dealId, address indexed buyer);
    event Answered(uint256 indexed dealId, uint16 probability, bytes32 salt, bool yes, string evidenceURI);
    event Disputed(uint256 indexed dealId, uint256 indexed disputeId, uint256 courtFee);
    event SellerUsdcPaid(uint256 indexed dealId, address indexed seller, uint256 amount);
    event SellerNativePaid(uint256 indexed dealId, address indexed seller, uint256 amount);
    event BuyerUsdcPaid(uint256 indexed dealId, address indexed buyer, uint256 amount);
    event BuyerNativePaid(uint256 indexed dealId, address indexed buyer, uint256 amount);

    error ZeroAddress();
    error BadDuration();
    error BadPrice();
    error BadBuyer();
    error EmptyQuestion();
    error ZeroHash();
    error BadSchedule();
    error WrongReserve(uint256 sent, uint256 required);
    error UnknownDeal();
    error NotSeller();
    error NotBuyer();
    error NotForSale();
    error SalesClosed();
    error NotSold();
    error TooEarly();
    error WindowClosed();
    error BadProbability();
    error HashMismatch();
    error NotAnswered();
    error NotFinal();
    error AlreadyClaimed();
    error NothingToClaim();
    error NativeTransferFailed();

    constructor(
        address usdc_,
        address court_,
        uint256 subcourtId,
        uint256 jurors,
        uint256 maxPrice_,
        uint64 revealWindow_,
        uint64 disputeWindow_,
        uint64 courtTimeout_
    ) CourtCases(IKlerosCourt(court_), subcourtId, jurors) {
        if (usdc_ == address(0)) revert ZeroAddress();
        if (maxPrice_ == 0 || maxPrice_ % PRICE_STEP != 0 || maxPrice_ > type(uint128).max) revert BadPrice();
        if (revealWindow_ == 0 || disputeWindow_ == 0 || courtTimeout_ == 0) revert BadDuration();
        usdc = IERC20(usdc_);
        maxPrice = maxPrice_;
        revealWindow = revealWindow_;
        disputeWindow = disputeWindow_;
        courtTimeout = courtTimeout_;
    }

    // ---------------------------------------------------------------- Deal

    /// @notice Offers one copy of a hidden forecast to one buyer. Takes 1.6 of the price in USDC as
    /// collateral and the current court fee in the native coin as a reserve.
    /// @param buyer The only address that can buy. Not zero and not the seller. It cannot be changed.
    /// @param questionURI `/ipfs/<CID>` of the question file, which is also the file the jurors get.
    /// @param commitHash See `commitHashOf`.
    function offer(
        address buyer,
        string calldata questionURI,
        bytes32 commitHash,
        uint256 price,
        uint64 salesClose,
        uint64 answerTime
    ) external payable nonReentrant returns (uint256 dealId) {
        if (buyer == address(0) || buyer == msg.sender) revert BadBuyer();
        if (bytes(questionURI).length == 0) revert EmptyQuestion();
        if (commitHash == bytes32(0)) revert ZeroHash();
        if (price == 0 || price % PRICE_STEP != 0 || price > maxPrice) revert BadPrice();
        if (salesClose <= block.timestamp || answerTime < salesClose || answerTime > block.timestamp + MAX_LEAD) {
            revert BadSchedule();
        }
        uint256 reserve = courtFee();
        if (msg.value != reserve) revert WrongReserve(msg.value, reserve);

        dealId = ++dealCount;
        Deal storage deal = _deals[dealId];
        deal.seller = msg.sender;
        deal.buyer = buyer;
        deal.status = DealStatus.Offered;
        deal.salesClose = salesClose;
        deal.answerTime = answerTime;
        // Casting is safe: the price is at most `maxPrice`, which fits in uint128.
        // forge-lint: disable-next-line(unsafe-typecast)
        deal.price = uint128(price);
        deal.courtReserve = reserve;
        deal.commitHash = commitHash;
        deal.questionURI = questionURI;

        emit Offered(dealId, msg.sender, buyer, questionURI, commitHash, price, reserve, salesClose, answerTime);
        usdc.safeTransferFrom(msg.sender, address(this), _collateral(price));
    }

    /// @notice Withdraws an unsold offer, also after sales close. The deposits are then paid by the seller's claims.
    function cancel(uint256 dealId) external nonReentrant {
        Deal storage deal = _existing(dealId);
        if (msg.sender != deal.seller) revert NotSeller();
        if (deal.status != DealStatus.Offered) revert NotForSale();
        deal.status = DealStatus.Cancelled;
        emit Cancelled(dealId);
    }

    /// @notice Pays the price. Only the buyer named in the offer can call it.
    function buy(uint256 dealId) external nonReentrant {
        Deal storage deal = _existing(dealId);
        if (deal.status != DealStatus.Offered) revert NotForSale();
        if (block.timestamp >= deal.salesClose) revert SalesClosed();
        if (msg.sender != deal.buyer) revert NotBuyer();
        deal.status = DealStatus.Sold;
        emit Bought(dealId, msg.sender);
        usdc.safeTransferFrom(msg.sender, address(this), deal.price);
    }

    /// @notice Reveals the forecast and states the answer.
    /// @param evidenceURI Evidence for the jurors if the answer is disputed. May be empty.
    function answer(uint256 dealId, uint16 probability, bytes32 salt, bool yes, string calldata evidenceURI)
        external
        nonReentrant
    {
        Deal storage deal = _existing(dealId);
        if (msg.sender != deal.seller) revert NotSeller();
        if (deal.status != DealStatus.Sold) revert NotSold();
        if (block.timestamp < deal.answerTime) revert TooEarly();
        if (block.timestamp >= uint256(deal.answerTime) + revealWindow) revert WindowClosed();
        if (probability > MAX_BPS) revert BadProbability();
        if (commitHashOf(msg.sender, probability, salt) != deal.commitHash) revert HashMismatch();

        deal.status = DealStatus.Answered;
        deal.answeredAt = uint64(block.timestamp);
        deal.probability = probability;
        deal.answerYes = yes;
        deal.answerEvidenceURI = evidenceURI;
        emit Answered(dealId, probability, salt, yes, evidenceURI);
    }

    /// @notice Sends the seller's answer to the court. The buyer pays exactly `courtFee()`.
    /// @param evidenceURI The buyer's evidence. May be empty.
    function dispute(uint256 dealId, string calldata evidenceURI) external payable nonReentrant {
        Deal storage deal = _existing(dealId);
        if (msg.sender != deal.buyer) revert NotBuyer();
        if (deal.status != DealStatus.Answered) revert NotAnswered();
        if (block.timestamp >= uint256(deal.answeredAt) + disputeWindow) revert WindowClosed();

        deal.status = DealStatus.Disputed;
        deal.disputedAt = uint64(block.timestamp);
        deal.courtFeePaid = msg.value;

        uint256 disputeId = _openCase(dealId, deal.questionURI);
        _publishEvidence(dealId, deal.seller, deal.answerEvidenceURI);
        _publishEvidence(dealId, msg.sender, evidenceURI);
        emit Disputed(dealId, disputeId, msg.value);
    }

    // -------------------------------------------------------------- Payout

    /// @notice Pays the seller's USDC of a final deal. Anyone may call it.
    function claimSellerUsdc(uint256 dealId) external nonReentrant {
        (Deal storage deal, uint256 amount,,,) = _finalDeal(dealId);
        _checkClaim(deal.sellerUsdcClaimed, amount);
        deal.sellerUsdcClaimed = true;
        address seller = deal.seller;
        emit SellerUsdcPaid(dealId, seller, amount);
        usdc.safeTransfer(seller, amount);
    }

    /// @notice Pays the seller's native coin of a final deal. Anyone may call it.
    function claimSellerNative(uint256 dealId) external nonReentrant {
        (Deal storage deal,,, uint256 amount,) = _finalDeal(dealId);
        _checkClaim(deal.sellerNativeClaimed, amount);
        deal.sellerNativeClaimed = true;
        address seller = deal.seller;
        emit SellerNativePaid(dealId, seller, amount);
        _sendNative(seller, amount);
    }

    /// @notice Pays the buyer's USDC of a final deal. Anyone may call it.
    function claimBuyerUsdc(uint256 dealId) external nonReentrant {
        (Deal storage deal,, uint256 amount,,) = _finalDeal(dealId);
        _checkClaim(deal.buyerUsdcClaimed, amount);
        deal.buyerUsdcClaimed = true;
        address buyer = deal.buyer;
        emit BuyerUsdcPaid(dealId, buyer, amount);
        usdc.safeTransfer(buyer, amount);
    }

    /// @notice Pays the buyer's native coin of a final deal. Anyone may call it.
    function claimBuyerNative(uint256 dealId) external nonReentrant {
        (Deal storage deal,,,, uint256 amount) = _finalDeal(dealId);
        _checkClaim(deal.buyerNativeClaimed, amount);
        deal.buyerNativeClaimed = true;
        address buyer = deal.buyer;
        emit BuyerNativePaid(dealId, buyer, amount);
        _sendNative(buyer, amount);
    }

    // ---------------------------------------------------------------- Read

    function getDeal(uint256 dealId) external view returns (Deal memory) {
        return _deals[dealId];
    }

    /// @notice What each side gets. Zero until the deal is final; does not change after a claim.
    function payouts(uint256 dealId)
        public
        view
        returns (bool ready, uint256 sellerUsdc, uint256 buyerUsdc, uint256 sellerNative, uint256 buyerNative)
    {
        Deal storage deal = _deals[dealId];
        Outcome outcome = _outcome(dealId, deal);
        if (outcome == Outcome.NotFinal) return (false, 0, 0, 0, 0);

        ready = true;
        uint256 price = deal.price;
        uint256 collateral = _collateral(price);
        sellerNative = deal.courtReserve;

        if (outcome == Outcome.Cancelled) {
            sellerUsdc = collateral;
        } else if (outcome == Outcome.Refunded) {
            sellerUsdc = collateral;
            buyerUsdc = price;
        } else if (outcome == Outcome.AnswerStands) {
            int256 share = _sellerShare(deal);
            // Casting is safe: the share is between -1.504 and 0.856 of the price, so neither sum is negative.
            // forge-lint: disable-next-line(unsafe-typecast)
            sellerUsdc = uint256(int256(collateral) + share);
            // forge-lint: disable-next-line(unsafe-typecast)
            buyerUsdc = uint256(int256(price) - share);
        } else {
            // No answer in time, or a false one: the buyer gets everything.
            buyerUsdc = collateral + price;
            if (outcome == Outcome.AnswerOverturned) {
                uint256 feePaid = deal.courtFeePaid;
                buyerNative = feePaid < sellerNative ? feePaid : sellerNative;
                sellerNative -= buyerNative;
            }
        }
    }

    /// @notice Hash that commits a seller to a forecast.
    /// @param probability Probability of Yes in basis points, at most `MAX_BPS`.
    /// @param salt 32 new random bytes for every offer.
    function commitHashOf(address seller, uint16 probability, bytes32 salt) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), seller, probability, salt));
    }

    // ------------------------------------------------------------ Internal

    function _existing(uint256 dealId) private view returns (Deal storage deal) {
        deal = _deals[dealId];
        if (deal.status == DealStatus.None) revert UnknownDeal();
    }

    /// @dev Once this returns anything but `NotFinal`, it returns the same for good: every limit is
    /// exclusive on one side, and a ruling at or after the timeout does not count.
    function _outcome(uint256 dealId, Deal storage deal) private view returns (Outcome) {
        DealStatus status = deal.status;
        if (status == DealStatus.Cancelled) return Outcome.Cancelled;
        if (status == DealStatus.Sold) {
            bool missed = block.timestamp >= uint256(deal.answerTime) + revealWindow;
            return missed ? Outcome.NoAnswer : Outcome.NotFinal;
        }
        if (status == DealStatus.Answered) {
            bool accepted = block.timestamp >= uint256(deal.answeredAt) + disputeWindow;
            return accepted ? Outcome.AnswerStands : Outcome.NotFinal;
        }
        if (status == DealStatus.Disputed) {
            uint256 deadline = uint256(deal.disputedAt) + courtTimeout;
            Case memory courtCase = getCase(dealId);
            if (courtCase.status == CaseStatus.Ruled && courtCase.ruledAt < deadline) {
                if (courtCase.ruling == RULING_REFUSED) return Outcome.Refunded;
                bool confirmed = courtCase.ruling == (deal.answerYes ? RULING_YES : RULING_NO);
                return confirmed ? Outcome.AnswerStands : Outcome.AnswerOverturned;
            }
            if (block.timestamp >= deadline) return Outcome.Refunded;
        }
        return Outcome.NotFinal;
    }

    function _collateral(uint256 price) private pure returns (uint256) {
        return price / PRICE_STEP * 8;
    }

    /// @dev Yes is scored as "ended higher" in a basket of one asset.
    function _sellerShare(Deal storage deal) private view returns (int256) {
        uint16[] memory probabilities = new uint16[](1);
        probabilities[0] = deal.probability;
        // Casting is safe: a score is between -1.504e10 and 0.856e10.
        // forge-lint: disable-next-line(unsafe-typecast)
        return ForecastScore.sellerShare(deal.price, int64(ForecastScore.score(probabilities, deal.answerYes ? 1 : 0)));
    }

    /// @dev The deal and its four amounts, for a claim. Reverts unless the deal exists and is final.
    function _finalDeal(uint256 dealId)
        private
        view
        returns (Deal storage deal, uint256 sellerUsdc, uint256 buyerUsdc, uint256 sellerNative, uint256 buyerNative)
    {
        deal = _existing(dealId);
        bool ready;
        (ready, sellerUsdc, buyerUsdc, sellerNative, buyerNative) = payouts(dealId);
        if (!ready) revert NotFinal();
    }

    /// @dev Each claim pays one coin to one side, once, and never a zero amount.
    function _checkClaim(bool claimed, uint256 amount) private pure {
        if (claimed) revert AlreadyClaimed();
        if (amount == 0) revert NothingToClaim();
    }

    function _sendNative(address to, uint256 amount) private {
        (bool sent,) = to.call{value: amount}("");
        if (!sent) revert NativeTransferFailed();
    }
}
