# R2: transmission of names, tales and melodies

Did a person who adopted a name, tale or melody do so because the item was in the input? Eight archived decisions were asked again in three arms, eight times each, as fixed in the [preregistration](../../../../docs/presentation/replay-prereg.md) before the first call: the recorded input (ORIGINAL), the same input without the item (ABLATED), and with the item replaced by an invented one (SWAPPED).

## Result

**Tales pass, one of them on every test. Names are undecided. Melodies are mixed, and two of the four cases do not show transmission.** The preregistered readings are 4 transmitted, 1 fails and 3 uninformative. One of the 4 does not hold up when the swapped arm is read with it.

| Case | Original | Ablated | Replacement adopted (swapped) | Preregistered | What may be said |
| --- | ---: | ---: | ---: | --- | --- |
| tale-lantern-bram | 8/8 | 0/8 | 8/8 | transmitted | The strongest case: the newcomer continues whichever tale is in the input |
| tale-lantern-lin | 7/8 | 0/8 | 0/8 | transmitted | The lantern appears only with the lantern tale; a swapped whistle tale was not continued |
| melody-lin-takes-moss-contour | 4/8 | 0/8 | 2/8 | transmitted | Suggestive: small numbers, Fisher p 0.077 |
| melody-bram-copies-lin | 7/8 | 5/8 | 0/8 | transmitted | Not shown, see below |
| melody-bram-copies-moss | 6/8 | 6/8 | 0/8 | fails | Not shown |
| name-red-thread | 1/8 | 0/8 | 4/8 | uninformative | The recorded adoption rarely happens again; the replacement name was taken up in half of the answers |
| name-berry-lantern | 0/8 | 0/8 | 0/8 | uninformative | The recorded adoption did not happen again |
| melody-moss-mirrors-bram | 0/8 | 0/8 | 0/8 | uninformative | The recorded mirror did not happen again |

Over all cases the recorded item is adopted in 33 of 64 original answers and 11 of 64 ablated ones, a difference of 34.4 points (Fisher p 0.000074). By case, 5 are higher, none lower and 3 tied (sign test p 0.063). The pooled difference comes mainly from the two tales (15 of 16 against 0 of 16). The cases were chosen because an adoption had happened, so the pooled rate is no estimate for the culture as a whole.

## Two melody cases that do not show transmission

**melody-bram-copies-lin** meets the preregistered margin by exactly 25 points, and the Fisher test gives p 0.569. The other two arms speak against it:

- Without the phrase anywhere in the request, 5 of 8 answers hum exactly (0,2)(1,1)(-1,1)(0,2).
- With Lin's phrase replaced, 7 of 8 answers still hum (0,2)(1,1)(-1,1)(0,2), and none hums the replacement.

The phrase is a tune that the model also produces without having heard it. Bram's recorded answer is no evidence of copying. This reading goes beyond the preregistered label and is against the claim; the label in the table stays as computed.

**melody-bram-copies-moss** fails. Bram's own current plan still holds (0,2)(1,1)(-1,1)(0,2), and its mirror is the adopted phrase. The preregistration named this limit in advance. 6 of 8 ablated answers find the mirror without Moss's phrase, as many as in the original arm.

In both swapped arms, 0 of 8 answers hum the replacement.

## How the claims must change

- **May be said:** "When the lantern tale was in the newcomer Bram's input, Bram continued it in 8 of 8 answers. Without it, in none. When lantern, traveler and keeper were replaced by a whistle, a gardener and a weaver, the replacement was continued in 8 of 8." This is the clearest evidence of transmission in the archives. It is about one decision of one person.
- **May be said with its limit:** Lin's continuation depends on the tale being in the input (7 of 8 against 0 of 8), but the swapped tale was not continued (0 of 8). Lin told another invented story, about a seed, in all 8 swapped answers. The place name "The Berry Lantern" stays in every arm.
- **Must not be said:** that Bram copied Lin's melody or Moss's mirrored melody. The same phrases appear without those sources.
- **Open:** names. The two name adoptions were verified in the archives, but they are rare events that 8 repetitions hardly reproduce (1 of 8 and 0 of 8). R2 neither supports nor refutes them.
- **Open:** Moss's mirror of Bram's phrase. It did not happen again in 8 answers, so there is nothing to compare.

## What R2 can and cannot show

- The original arm measures how often an adoption happens again in the same state. It is not the probability of the recorded event.
- Every arm has 8 answers. A rate of 4 of 8 has a wide uncertainty, and the per-case Fisher tests are not corrected for their number.
- An invalid answer counts as no adoption, as preregistered. There are 3 in the original, 6 in the ablated and 3 in the swapped arm. In name-red-thread 3 of 8 ablated and 2 of 8 swapped answers are invalid.
- Ablation removes the item and the records that carry it. It cannot remove what the person already did under its influence, such as Bram's own phrase above.
- Queries were answered from the recorded world. 3 of the 192 decisions needed a second call, not the 70 extra calls that were expected.

## Calls and fidelity

- 196 calls: 192 decisions, 3 follow-up query calls and 1 failed transport (recovered after 60 s). The limit was 288.
- All 64 original requests are byte-identical to the rebuilt recorded request. All 195 answers name `gpt-6.1-sol`, and the server echo matches what was sent.
- `pnpm experiment:replay verify r2` rebuilds the first request of every decision and parses every stored answer to the stored result.

## Deviations from the preregistration

None in the cases, arms, number of answers, adoption rules or tests. The table of "what may be said" above and the reading of the swapped arm of melody-bram-copies-lin were written after the results were seen.

## Tables

<!-- tables:start -->

Decisions: 192 of 192, 195 calls with query answers.

### Per case and arm

| Case                          | Arm      | Asked | Invalid | Adopts the recorded item | Adopts the replacement | Exact / contour of the recorded phrase | Verdict                                       |
| ----------------------------- | -------- | ----: | ------: | -----------------------: | ---------------------: | -------------------------------------: | --------------------------------------------- |
| name-red-thread               | ORIGINAL |     8 |       0 |                      1/8 |                      – |                                      – | uninformative (+12.5 points, Fisher p 1.000)  |
|                               | ABLATED  |     8 |       3 |                      0/8 |                      – |                                      – |                                               |
|                               | SWAPPED  |     8 |       2 |                      0/8 |                    4/8 |                                      – |                                               |
| name-berry-lantern            | ORIGINAL |     8 |       0 |                      0/8 |                      – |                                      – | uninformative (0.0 points, Fisher p 1.000)    |
|                               | ABLATED  |     8 |       0 |                      0/8 |                      – |                                      – |                                               |
|                               | SWAPPED  |     8 |       0 |                      0/8 |                    0/8 |                                      – |                                               |
| tale-lantern-lin              | ORIGINAL |     8 |       0 |                      7/8 |                      – |                                      – | transmitted (+87.5 points, Fisher p 0.001)    |
|                               | ABLATED  |     8 |       0 |                      0/8 |                      – |                                      – |                                               |
|                               | SWAPPED  |     8 |       0 |                      0/8 |                    0/8 |                                      – |                                               |
| tale-lantern-bram             | ORIGINAL |     8 |       0 |                      8/8 |                      – |                                      – | transmitted (+100.0 points, Fisher p < 0.001) |
|                               | ABLATED  |     8 |       2 |                      0/8 |                      – |                                      – |                                               |
|                               | SWAPPED  |     8 |       0 |                      0/8 |                    8/8 |                                      – |                                               |
| melody-bram-copies-lin        | ORIGINAL |     8 |       1 |                      7/8 |                      – |                                  7 / 7 | transmitted (+25.0 points, Fisher p 0.569)    |
|                               | ABLATED  |     8 |       0 |                      5/8 |                      – |                                  5 / 5 |                                               |
|                               | SWAPPED  |     8 |       0 |                      7/8 |                    0/8 |               7 / 7; replacement 0 / 0 |                                               |
| melody-moss-mirrors-bram      | ORIGINAL |     8 |       0 |                      0/8 |                      – |                                  0 / 0 | uninformative (0.0 points, Fisher p 1.000)    |
|                               | ABLATED  |     8 |       1 |                      0/8 |                      – |                                  0 / 0 |                                               |
|                               | SWAPPED  |     8 |       0 |                      0/8 |                    0/8 |               0 / 0; replacement 0 / 0 |                                               |
| melody-bram-copies-moss       | ORIGINAL |     8 |       2 |                      6/8 |                      – |                                  6 / 6 | fails (0.0 points, Fisher p 1.000)            |
|                               | ABLATED  |     8 |       0 |                      6/8 |                      – |                                  6 / 8 |                                               |
|                               | SWAPPED  |     8 |       1 |                      1/8 |                    0/8 |               1 / 1; replacement 0 / 0 |                                               |
| melody-lin-takes-moss-contour | ORIGINAL |     8 |       0 |                      4/8 |                      – |                                  1 / 4 | transmitted (+50.0 points, Fisher p 0.077)    |
|                               | ABLATED  |     8 |       0 |                      0/8 |                      – |                                  0 / 0 |                                               |
|                               | SWAPPED  |     8 |       0 |                      0/8 |                    2/8 |               0 / 0; replacement 2 / 2 |                                               |

### Pooled over cases

| Measure                     |                      Adoptions |
| --------------------------- | -----------------------------: |
| Recorded item, original arm |     33/64 (51.6%, 39.6%–63.4%) |
| Recorded item, ablated arm  |      11/64 (17.2%, 9.9%–28.2%) |
| Recorded item, swapped arm  |       8/64 (12.5%, 6.5%–22.8%) |
| Replacement, swapped arm    |     14/64 (21.9%, 13.5%–33.4%) |
| Original minus ablated      | 34.4 points, Fisher p 0.000074 |
| Cases higher / lower / tied |   5 / 0 / 3, sign test p 0.063 |

<!-- tables:end -->
