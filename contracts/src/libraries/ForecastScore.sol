// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title ForecastScore
/// @notice Scores a forecast against round outcomes and splits the price of one copy.
/// @dev Rules: docs/specs/contract.md, sections 3 and 4. A score of `SCALE` is 100% of the price.
library ForecastScore {
    /// @notice 100% of the price.
    int256 internal constant SCALE = 1e10;
    uint256 private constant USCALE = 1e10;

    /// @notice Score of an entry that was not revealed in time: -160% of the price.
    int256 internal constant UNREVEALED_SCORE = -16e9;

    /// @notice Probabilities are in basis points and are clipped to 20-80%.
    uint16 internal constant MIN_PROBABILITY = 2_000;
    uint16 internal constant MAX_PROBABILITY = 8_000;

    uint256 private constant BPS = 10_000;
    uint256 private constant HALF = 5_000;

    /// @dev Weights of the calibration part and of the side part, in percent.
    int256 private constant ACCURACY_WEIGHT = 90;
    int256 private constant SIDE_WEIGHT = 10;

    /// @dev One asset's score is built at 1e8 per 100% and weighted by percent, which gives `SCALE`.
    int256 private constant UNIT = 1e8;

    error EmptyForecast();

    /// @notice Clips a probability in basis points to the allowed range.
    function clip(uint16 probability) internal pure returns (uint16) {
        if (probability < MIN_PROBABILITY) return MIN_PROBABILITY;
        if (probability > MAX_PROBABILITY) return MAX_PROBABILITY;
        return probability;
    }

    /// @notice Mean score of a forecast over the basket.
    /// @param probabilities Probability that each asset ends higher, in basis points, in basket order.
    /// @param outcomes Bit `i` is 1 when asset `i` ended higher.
    /// @return Score where `SCALE` is 100% of the price, truncated toward zero.
    function score(uint16[] memory probabilities, uint256 outcomes) internal pure returns (int256) {
        uint256 count = probabilities.length;
        if (count == 0) revert EmptyForecast();

        int256 sum = 0;
        for (uint256 i; i < count; ++i) {
            uint256 probability = clip(probabilities[i]);
            bool up = (outcomes >> i) & 1 == 1;
            // Distance between the stated probability and what happened, 2000 to 8000.
            uint256 miss = up ? BPS - probability : probability;

            // Casting to int256 is safe: `miss` is at most 8000, so the product is at most 2.56e8.
            // forge-lint: disable-next-line(unsafe-typecast)
            int256 accuracy = UNIT - int256(4 * miss * miss);
            int256 side = 0;
            if (miss < HALF) side = UNIT;
            else if (miss > HALF) side = -UNIT;

            sum += ACCURACY_WEIGHT * accuracy + SIDE_WEIGHT * side;
        }
        // Casting to int256 is safe: `count` is an array length.
        // forge-lint: disable-next-line(unsafe-typecast)
        return sum / int256(count);
    }

    /// @notice Seller's share of one copy: positive is earned from the price, negative is lost from the collateral.
    /// @dev Rounded down for negative scores too, so the buyer always receives the rounding remainder.
    /// The price is a `uint128` and the score an `int64`, as the market stores them, so the result always fits.
    function sellerShare(uint128 price, int64 forecastScore) internal pure returns (int256) {
        if (forecastScore >= 0) {
            // Casting is safe: the score is not negative, and the quotient is below 2^182.
            // forge-lint: disable-next-line(unsafe-typecast)
            return int256(uint256(price) * uint256(uint64(forecastScore)) / USCALE);
        }
        // Casting is safe: widening first makes the negation of the smallest int64 representable.
        // forge-lint: disable-next-line(unsafe-typecast)
        uint256 loss = uint256(-int256(forecastScore));
        // Casting is safe: the quotient is below 2^182.
        // forge-lint: disable-next-line(unsafe-typecast)
        return -int256((uint256(price) * loss + USCALE - 1) / USCALE);
    }
}
