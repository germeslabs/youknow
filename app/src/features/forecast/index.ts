export {
	ForecastStatus,
	type ForecastStatusName,
} from "./components/forecast-status";
// Pure rules, for the page regions and screens that combine this slice with others.
export {
	answerOf,
	countRight,
	isRight,
	probabilityOf,
} from "./domain/answers";
export {
	buyerPayout,
	type DealFacts,
	type Ending,
	endingOf,
	isUnderCent,
	sellerGain,
} from "./domain/ending";
export {
	formatExactUsdc,
	formatSignedUsdc,
	formatUsdc,
	returnLimits,
	type ScoredCall,
	usdc,
} from "./domain/money";
