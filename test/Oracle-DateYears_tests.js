/**
* Unit tests for the years-0-through-99 correction of the oracledb date builder.  No database needed.
*
* @license MIT
* @author Steven Velozo <steven@velozo.com>
*/
const Chai = require('chai');
const Expect = Chai.expect;
const libPath = require('path');

const libDateYears = require('../source/Meadow-Oracle-DateYears.js');

/**
 * A stand-in for a driver utility module whose makeDate has the two-digit-year rule.
 *
 * @return {{ makeDate: Function, Calls: number }}
 */
function newFaultyUtility()
{
	const tmpUtility = { Calls: 0 };
	tmpUtility.makeDate = function (pUseLocal, pYear, pMonth, pDay, pHour, pMinute, pSecond, pFractionalMilliseconds, pOffsetMinutes)
	{
		tmpUtility.Calls++;
		if (pUseLocal)
		{
			return new Date(pYear, pMonth - 1, pDay, pHour, pMinute, pSecond, pFractionalMilliseconds);
		}
		return new Date(Date.UTC(pYear, pMonth - 1, pDay, pHour, pMinute, pSecond, pFractionalMilliseconds) - ((pOffsetMinutes || 0) * 60000));
	};
	return tmpUtility;
}

suite('Meadow-Connection-Oracle date years 0-99',
	() =>
	{
		suite('buildDate',
			() =>
			{
				test('keeps a local year below 100 with its time of day',
					() =>
					{
						const tmpDate = libDateYears.buildDate(true, 12, 3, 12, 10, 20, 30, 123, 0);
						Expect(tmpDate.getFullYear()).to.equal(12);
						Expect(tmpDate.getMonth()).to.equal(2);
						Expect(tmpDate.getDate()).to.equal(12);
						Expect(tmpDate.getHours()).to.equal(10);
						Expect(tmpDate.getMinutes()).to.equal(20);
						Expect(tmpDate.getSeconds()).to.equal(30);
						Expect(tmpDate.getMilliseconds()).to.equal(123);
					});

				test('keeps a UTC year below 100 and applies the offset',
					() =>
					{
						Expect(libDateYears.buildDate(false, 12, 3, 12, 10, 20, 30, 0, 0).toISOString()).to.equal('0012-03-12T10:20:30.000Z');
						Expect(libDateYears.buildDate(false, 0, 1, 1, 0, 0, 0, 0, 60).toISOString()).to.equal('-000001-12-31T23:00:00.000Z');
					});

				test('keeps February 29 of a leap year below 100',
					() =>
					{
						Expect(libDateYears.buildDate(false, 4, 2, 29, 0, 0, 0, 0, 0).toISOString()).to.equal('0004-02-29T00:00:00.000Z');
					});
			});

		suite('correctDriverUtility',
			() =>
			{
				test('wraps a faulty makeDate so years 0 through 99 keep their century',
					() =>
					{
						const tmpUtility = newFaultyUtility();
						const tmpStatus = libDateYears.correctDriverUtility(tmpUtility);
						Expect(tmpStatus.Installed).to.equal(true);
						Expect(tmpStatus.Needed).to.equal(true);
						Expect(tmpUtility.makeDate(false, 12, 3, 12, 0, 0, 0, 0, 0).toISOString()).to.equal('0012-03-12T00:00:00.000Z');
						Expect(tmpUtility.makeDate(false, 99, 12, 31, 23, 59, 59, 999, 0).toISOString()).to.equal('0099-12-31T23:59:59.999Z');
						Expect(tmpUtility.makeDate(true, 12, 3, 12, 0, 0, 0, 0, 0).getFullYear()).to.equal(12);
					});

				test('hands every other year to the driver unchanged',
					() =>
					{
						const tmpUtility = newFaultyUtility();
						libDateYears.correctDriverUtility(tmpUtility);
						const tmpCalls = tmpUtility.Calls;
						Expect(tmpUtility.makeDate(false, 1912, 3, 12, 0, 0, 0, 0, 0).toISOString()).to.equal('1912-03-12T00:00:00.000Z');
						Expect(tmpUtility.makeDate(false, 100, 1, 1, 0, 0, 0, 0, 0).toISOString()).to.equal('0100-01-01T00:00:00.000Z');
						Expect(tmpUtility.makeDate(false, 2026, 12, 22, 17, 30, 0, 500, 0).toISOString()).to.equal('2026-12-22T17:30:00.500Z');
						Expect(tmpUtility.Calls).to.equal(tmpCalls + 3);
					});

				test('is idempotent',
					() =>
					{
						const tmpUtility = newFaultyUtility();
						libDateYears.correctDriverUtility(tmpUtility);
						const fCorrected = tmpUtility.makeDate;
						const tmpStatus = libDateYears.correctDriverUtility(tmpUtility);
						Expect(tmpStatus.Installed).to.equal(true);
						Expect(tmpUtility.makeDate).to.equal(fCorrected);
					});

				test('leaves a makeDate that already keeps the years alone',
					() =>
					{
						const tmpUtility = { makeDate: libDateYears.buildDate };
						const tmpStatus = libDateYears.correctDriverUtility(tmpUtility);
						Expect(tmpStatus.Installed).to.equal(false);
						Expect(tmpStatus.Needed).to.equal(false);
						Expect(tmpUtility.makeDate).to.equal(libDateYears.buildDate);
					});

				test('reports a driver with no makeDate',
					() =>
					{
						const tmpStatus = libDateYears.correctDriverUtility({});
						Expect(tmpStatus.Installed).to.equal(false);
						Expect(tmpStatus.Reason).to.contain('no makeDate');
					});

				test('reports a makeDate that throws on the check',
					() =>
					{
						const tmpUtility = { makeDate: () => { throw new Error('unexpected arguments'); } };
						const tmpStatus = libDateYears.correctDriverUtility(tmpUtility);
						Expect(tmpStatus.Installed).to.equal(false);
						Expect(tmpStatus.Reason).to.contain('unexpected arguments');
					});
			});

		suite('the installed oracledb',
			() =>
			{
				test('loading the connector corrects the driver it requires',
					() =>
					{
						const libMeadowConnectionOracle = require('../source/Meadow-Connection-Oracle.js');
						const tmpUtility = require(libPath.join(libPath.dirname(require.resolve('oracledb')), 'lib', 'util.js'));
						Expect(libMeadowConnectionOracle).to.be.a('function');
						Expect(tmpUtility.makeDate(true, 12, 3, 12, 0, 0, 0, 0, 0).getFullYear()).to.equal(12);
						Expect(tmpUtility.makeDate(false, 12, 3, 12, 0, 0, 0, 0, 0).getUTCFullYear()).to.equal(12);
						Expect(libDateYears.installDateYearCorrection().Installed).to.equal(true);
					});
			});
	});
