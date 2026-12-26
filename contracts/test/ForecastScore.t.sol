// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ForecastScore} from "../src/libraries/ForecastScore.sol";

/// @dev Exposes the internal library through external calls, so that reverts can be expected.
contract ForecastScoreHarness {
    function score(uint16[] memory probabilities, uint256 outcomes) external pure returns (int256) {
        return ForecastScore.score(probabilities, outcomes);
    }

    function sellerShare(uint128 price, int64 forecastScore) external pure returns (int256) {
        return ForecastScore.sellerShare(price, forecastScore);
    }

    function clip(uint16 probability) external pure returns (uint16) {
        return ForecastScore.clip(probability);
    }
}

contract ForecastScoreTest is Test {
    ForecastScoreHarness internal lib;

    uint256 internal constant UP = 1;
    uint256 internal constant DOWN = 0;

    function setUp() public {
        lib = new ForecastScoreHarness();
    }

    function _one(uint16 probability) internal pure returns (uint16[] memory probabilities) {
        probabilities = new uint16[](1);
        probabilities[0] = probability;
    }

    // ------------------------------------------------------------ Formula

    /// Every row of the score table in the specification.
    function test_Score_MatchesSpecificationTable() public view {
        assertEq(lib.score(_one(5_500), UP), 2_710_000_000, "55% came true");
        assertEq(lib.score(_one(5_500), DOWN), -2_890_000_000, "55% did not");
        assertEq(lib.score(_one(6_000), UP), 4_240_000_000, "60% came true");
        assertEq(lib.score(_one(6_000), DOWN), -4_960_000_000, "60% did not");
        assertEq(lib.score(_one(7_000), UP), 6_760_000_000, "70% came true");
        assertEq(lib.score(_one(7_000), DOWN), -9_640_000_000, "70% did not");
        assertEq(lib.score(_one(8_000), UP), 8_560_000_000, "80% came true");
        assertEq(lib.score(_one(8_000), DOWN), -15_040_000_000, "80% did not");
    }

    function test_Score_FiftyPercentIsZeroOnEitherOutcome() public view {
        assertEq(lib.score(_one(5_000), UP), 0);
        assertEq(lib.score(_one(5_000), DOWN), 0);
    }

    /// A probability below 50% is a forecast of "not higher" and scores like its mirror.
    function test_Score_BelowFiftyMirrorsAboveFifty() public view {
        assertEq(lib.score(_one(4_000), DOWN), lib.score(_one(6_000), UP));
        assertEq(lib.score(_one(4_000), UP), lib.score(_one(6_000), DOWN));
        assertEq(lib.score(_one(2_000), DOWN), 8_560_000_000);
        assertEq(lib.score(_one(2_000), UP), -15_040_000_000);
    }

    // ----------------------------------------------------------- Clipping

    function test_Score_ClipsToTwentyAndEightyPercent() public view {
        assertEq(lib.score(_one(9_500), UP), lib.score(_one(8_000), UP), "95% counts as 80%");
        assertEq(lib.score(_one(9_500), DOWN), lib.score(_one(8_000), DOWN), "95% counts as 80%");
        assertEq(lib.score(_one(500), UP), lib.score(_one(2_000), UP), "5% counts as 20%");
        assertEq(lib.score(_one(500), DOWN), lib.score(_one(2_000), DOWN), "5% counts as 20%");
        assertEq(lib.score(_one(type(uint16).max), DOWN), -15_040_000_000, "the largest input");
        assertEq(lib.score(_one(0), UP), -15_040_000_000, "the smallest input");
    }

    function test_Clip() public view {
        assertEq(lib.clip(0), 2_000);
        assertEq(lib.clip(1_999), 2_000);
        assertEq(lib.clip(2_000), 2_000);
        assertEq(lib.clip(6_200), 6_200);
        assertEq(lib.clip(8_000), 8_000);
        assertEq(lib.clip(8_001), 8_000);
        assertEq(lib.clip(type(uint16).max), 8_000);
    }

    // ------------------------------------------------------------- Basket

    /// Forecast [62%, 45%]: bit 0 is the first asset.
    function test_Score_IsTheMeanOverTheBasket() public view {
        uint16[] memory probabilities = new uint16[](2);
        probabilities[0] = 6_200;
        probabilities[1] = 4_500;

        // First asset up, second not: both sides right. (4_801_600_000 + 2_710_000_000) / 2
        assertEq(lib.score(probabilities, 1), 3_755_800_000);
        // First asset not up, second up: both sides wrong. (-5_838_400_000 - 2_890_000_000) / 2
        assertEq(lib.score(probabilities, 2), -4_364_200_000);
    }

    /// A miss on one asset is offset by hits on the others.
    function test_Score_OneMissIsOffsetByHits() public view {
        uint16[] memory probabilities = new uint16[](3);
        probabilities[0] = 6_000;
        probabilities[1] = 6_000;
        probabilities[2] = 6_000;

        // Two hits and one miss: (4_240_000_000 * 2 - 4_960_000_000) / 3, truncated toward zero.
        assertEq(lib.score(probabilities, 3), 1_173_333_333);
        // One hit and two misses: truncation toward zero, not down.
        assertEq(lib.score(probabilities, 1), -1_893_333_333);
    }

    /// Outcomes of assets 8 to 15 must be read from their own bits.
    function test_Score_ReadsOutcomeBitsAboveSeven() public view {
        for (uint256 size = 9; size <= 16; size += 7) {
            uint16[] memory probabilities = new uint16[](size);
            for (uint256 i; i < size; ++i) {
                probabilities[i] = 8_000;
            }
            assertEq(lib.score(probabilities, 0), -15_040_000_000, "no bit set");

            // Exactly one asset ended higher: one hit, the rest missed.
            int256 expected = (8_560_000_000 - 15_040_000_000 * int256(size - 1)) / int256(size);
            for (uint256 i; i < size; ++i) {
                assertEq(lib.score(probabilities, 1 << i), expected, "one bit set");
            }
            assertEq(lib.score(probabilities, (1 << size) - 1), 8_560_000_000, "all bits set");
        }
    }

    /// Bits beyond the basket are ignored.
    function test_Score_IgnoresBitsBeyondTheBasket() public view {
        assertEq(lib.score(_one(6_000), 2), lib.score(_one(6_000), DOWN));
        assertEq(lib.score(_one(6_000), 3), lib.score(_one(6_000), UP));
    }

    function test_Score_RevertsOnEmptyForecast() public {
        vm.expectRevert(ForecastScore.EmptyForecast.selector);
        lib.score(new uint16[](0), 0);
    }

    // -------------------------------------------------------------- Fuzz

    function testFuzz_Score_StaysWithinBounds(uint16[16] memory raw, uint8 size, uint256 outcomes) public view {
        uint256 count = bound(size, 1, 16);
        uint16[] memory probabilities = new uint16[](count);
        for (uint256 i; i < count; ++i) {
            probabilities[i] = raw[i];
        }
        int256 result = lib.score(probabilities, outcomes);
        assertGe(result, -15_040_000_000);
        assertLe(result, 8_560_000_000);
        assertGt(result, ForecastScore.UNREVEALED_SCORE, "a revealed forecast always beats an unrevealed one");
    }

    /// Stating p for "higher" is the same forecast as stating 1 - p for "not higher".
    function testFuzz_Score_IsSymmetric(uint16 probability, bool up) public view {
        probability = uint16(bound(probability, 0, 10_000));
        int256 direct = lib.score(_one(probability), up ? UP : DOWN);
        int256 mirrored = lib.score(_one(10_000 - probability), up ? DOWN : UP);
        assertEq(direct, mirrored);
    }

    /// Moving the stated probability toward the outcome never lowers the score.
    function testFuzz_Score_IsMonotonic(uint16 lower, uint16 higher) public view {
        lower = uint16(bound(lower, 0, 10_000));
        higher = uint16(bound(higher, lower, 10_000));
        assertLe(lib.score(_one(lower), UP), lib.score(_one(higher), UP));
        assertGe(lib.score(_one(lower), DOWN), lib.score(_one(higher), DOWN));
    }

    // ------------------------------------------------------- Seller share

    /// The example from the specification: price 10 USDC, forecast 80% on one asset.
    function test_SellerShare_SpecificationExample() public view {
        uint128 price = 10_000_000;
        assertEq(lib.sellerShare(price, 8_560_000_000), 8_560_000, "seller earns 8.56");
        assertEq(lib.sellerShare(price, -15_040_000_000), -15_040_000, "seller loses 15.04");
        assertEq(lib.sellerShare(price, 0), 0);
        assertEq(lib.sellerShare(price, int64(ForecastScore.UNREVEALED_SCORE)), -16_000_000, "seller loses 16.00");
    }

    function test_SellerShare_RoundsDownForBothSigns() public view {
        // 5 * 0.271 = 1.355
        assertEq(lib.sellerShare(5, 2_710_000_000), 1);
        // 5 * -0.289 = -1.445
        assertEq(lib.sellerShare(5, -2_890_000_000), -2);
        // 5 * -1.504 = -7.52, and the collateral of one copy is 8.
        assertEq(lib.sellerShare(5, -15_040_000_000), -8);
        // An exact product is not rounded.
        assertEq(lib.sellerShare(10, -5_000_000_000), -5);
    }

    /// The collateral of one copy, 1.6 of the price, covers the worst loss even after rounding,
    /// and the seller never earns more than the price.
    function testFuzz_SellerShare_IsCoveredByCollateral(uint128 steps, int64 forecastScore) public view {
        uint128 price = uint128(bound(steps, 1, type(uint128).max / 5) * 5);
        forecastScore = int64(bound(forecastScore, ForecastScore.UNREVEALED_SCORE, 8_560_000_000));

        int256 share = lib.sellerShare(price, forecastScore);
        uint256 collateralPerCopy = uint256(price) * 16 / 10;

        assertLe(share, int256(uint256(price)));
        assertGe(share, -int256(collateralPerCopy));
        if (forecastScore >= 0) assertGe(share, 0);
        else assertLe(share, 0);
    }

    /// Rounding down means the share is the floor of the exact product, for every input the types allow.
    function testFuzz_SellerShare_IsFloor(uint128 price, int64 forecastScore) public view {
        int256 share = lib.sellerShare(price, forecastScore);
        int256 product = int256(uint256(price)) * int256(forecastScore);

        assertLe(share * ForecastScore.SCALE, product);
        assertGt((share + 1) * ForecastScore.SCALE, product);
    }

    function test_SellerShare_ExtremeInputsDoNotOverflow() public view {
        assertLt(lib.sellerShare(type(uint128).max, type(int64).min), 0);
        assertGt(lib.sellerShare(type(uint128).max, type(int64).max), 0);
    }
}
