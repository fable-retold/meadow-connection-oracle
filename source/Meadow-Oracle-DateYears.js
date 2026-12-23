/**
* Keeps Oracle dates in the years 0 through 99 in their own century.
*
* oracledb builds each DATE and TIMESTAMP it reads with `new Date(year, ...)` (local time) or `Date.UTC(year, ...)`.
* Both read a year from 0 through 99 as 1900 through 1999, so a stored 0012-03-12 comes back as 1912-03-12, and
* written back it no longer matches the row it came from. This wraps the driver's date builder so those years are
* built without that rule; every other year goes to the driver unchanged.
*
* The builder is `makeDate` in oracledb's lib/util.js: not a public API. `installDateYearCorrection` checks that it
* exists and still has the fault before wrapping it, and reports what it did, so a driver change shows up as a
* logged status rather than as wrong data.
*
* @license MIT
* @author Steven Velozo <steven@velozo.com>
*/
const libPath = require('path');

const CORRECTED_MARK = '__MeadowDateYearCorrected';

/**
 * @typedef {object} DateYearCorrectionStatus
 * @property {boolean} Installed - the driver's date builder is wrapped
 * @property {boolean} Needed - the driver reads years 0 through 99 into the 1900s
 * @property {string} Reason
 */

/**
 * Build a Date from the driver's date parts without the two-digit-year rule.
 *
 * @param {boolean} pUseLocal - true for local wall-clock time (DATE, TIMESTAMP), false for UTC
 * @param {number} pYear
 * @param {number} pMonth - 1 through 12
 * @param {number} pDay
 * @param {number} pHour
 * @param {number} pMinute
 * @param {number} pSecond
 * @param {number} pFractionalMilliseconds
 * @param {number} pOffsetMinutes - subtracted from a UTC value
 * @return {Date}
 */
function buildDate(pUseLocal, pYear, pMonth, pDay, pHour, pMinute, pSecond, pFractionalMilliseconds, pOffsetMinutes)
{
	if (pUseLocal)
	{
		const tmpLocal = new Date(2000, pMonth - 1, pDay, pHour, pMinute, pSecond, pFractionalMilliseconds || 0);
		tmpLocal.setFullYear(pYear, pMonth - 1, pDay);
		return tmpLocal;
	}
	const tmpUTC = new Date(Date.UTC(2000, pMonth - 1, pDay, pHour, pMinute, pSecond, pFractionalMilliseconds || 0));
	tmpUTC.setUTCFullYear(pYear, pMonth - 1, pDay);
	return new Date(tmpUTC.getTime() - ((pOffsetMinutes || 0) * 60000));
}

/**
 * Does this date builder read a year below 100 into the 1900s?
 *
 * @param {Function} fMakeDate
 * @return {boolean}
 */
function isFaulty(fMakeDate)
{
	return (fMakeDate(true, 12, 3, 12, 0, 0, 0, 0, 0).getFullYear() !== 12) || (fMakeDate(false, 12, 3, 12, 0, 0, 0, 0, 0).getUTCFullYear() !== 12);
}

/**
 * Wrap a driver utility module's `makeDate` so years 0 through 99 keep their century. Idempotent.
 *
 * @param {object} pDriverUtility - oracledb's lib/util.js exports
 * @return {DateYearCorrectionStatus}
 */
function correctDriverUtility(pDriverUtility)
{
	if (!pDriverUtility || (typeof (pDriverUtility.makeDate) !== 'function'))
	{
		return { Installed: false, Needed: false, Reason: 'this oracledb has no makeDate in lib/util.js; years 0 through 99 are not checked' };
	}
	if (pDriverUtility.makeDate[CORRECTED_MARK])
	{
		return { Installed: true, Needed: true, Reason: 'already corrected' };
	}
	const fOriginal = pDriverUtility.makeDate;
	try
	{
		if (!isFaulty(fOriginal))
		{
			return { Installed: false, Needed: false, Reason: 'this oracledb already keeps years 0 through 99' };
		}
	}
	catch (pError)
	{
		return { Installed: false, Needed: false, Reason: `checking oracledb's makeDate failed: ${pError.message}` };
	}
	const fCorrected = function (pUseLocal, pYear, pMonth, pDay, pHour, pMinute, pSecond, pFractionalMilliseconds, pOffsetMinutes)
	{
		if ((typeof (pYear) === 'number') && (pYear >= 0) && (pYear < 100))
		{
			return buildDate(pUseLocal, pYear, pMonth, pDay, pHour, pMinute, pSecond, pFractionalMilliseconds, pOffsetMinutes);
		}
		return fOriginal.apply(this, arguments);
	};
	fCorrected[CORRECTED_MARK] = true;
	pDriverUtility.makeDate = fCorrected;
	if (isFaulty(pDriverUtility.makeDate))
	{
		pDriverUtility.makeDate = fOriginal;
		return { Installed: false, Needed: true, Reason: 'the corrected makeDate still read year 12 as 1912; left unchanged' };
	}
	return { Installed: true, Needed: true, Reason: 'oracledb read years 0 through 99 as 1900 through 1999; corrected' };
}

/**
 * Correct the oracledb that `require('oracledb')` resolves to from this module.
 *
 * @return {DateYearCorrectionStatus}
 */
function installDateYearCorrection()
{
	let tmpUtility = null;
	try
	{
		tmpUtility = require(libPath.join(libPath.dirname(require.resolve('oracledb')), 'lib', 'util.js'));
	}
	catch (pError)
	{
		return { Installed: false, Needed: false, Reason: `oracledb's lib/util.js could not be loaded: ${pError.message}` };
	}
	return correctDriverUtility(tmpUtility);
}

module.exports = { buildDate, isFaulty, correctDriverUtility, installDateYearCorrection };
