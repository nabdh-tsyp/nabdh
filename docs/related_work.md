# Related work, and what NABDH adds

NABDH builds on published ideas. This page says which ones, and what is new in the way NABDH
combines them. Confirm volume and page numbers on IEEE Xplore before final citation in the paper.

## 1. Grid frequency as a fingerprint (ENF)

- **Audio forensics.** The Electric Network Frequency (ENF) criterion uses the mains hum
  captured in a recording to date it and detect edits [1]. NABDH reuses the same physical
  fact: every device on a synchronous grid sees the same frequency wobble at the same time.
- **Wide-area frequency monitoring.** FNET/GridEye records grid frequency with GPS-timed
  recorders across North America and uses it to detect generator trips and oscillations [2].
  It shows that a cheap distribution-level measurement carries grid-wide information.
- **Authenticating measurement data with ENF.** Cui et al. use the spatio-temporal signature
  of ENF to detect spoofed synchrophasor (PMU) data [3]. This is the closest work to NABDH.

**What NABDH adds.** Earlier ENF authentication targets a few high-rate PMUs on the
transmission grid. NABDH applies the idea to ordinary 1-second smart-meter data on a
low-voltage feeder, adds a second, local fingerprint (the feeder voltage rhythm) that an outside
forger cannot copy, and searches the past to tell replayed data from invented data and give the
exact delay.

## 2. Watermarks against replay attacks

Mo and Sinopoli detect replay attacks on control systems by injecting a small random watermark
signal and checking that it comes back [4]; dynamic watermarking generalises this [5].

**What NABDH adds.** NABDH needs no injected signal. The grid's own frequency wobble acts as a
free, natural watermark that is already present in every honest measurement.

## 3. False data and energy theft

- False data injection can bypass bad-data detection in state estimation [6].
- Energy theft in smart-metering systems is surveyed in [7]; data-driven detectors learn
  each customer's consumption pattern [8].

**What NABDH adds.** Pattern-based theft detectors flag homes whose consumption looks
unusual, which can accuse honest families. NABDH accuses a meter only when an energy gap opens
at the transformer **in the same second** that meter's reading drops by the same amount, and
checks with Ohm's law that the home's real use did not change (an honest drop raises the home's
own voltage; a meter that only reports less does not).

## 4. Anomaly detection, audit and privacy

- Isolation Forest [9] is NABDH's safety net and its baseline.
- The hash-chained decision log follows the secure audit-log design of [10].
- Nodes share heartbeat signatures and attack patterns, never household readings, in the spirit
  of federated learning [11] and of Tunisian personal-data law [12].

## 5. One fact the demo relies on

Tunisia, Algeria and Morocco are synchronised with the Continental European grid through the
Morocco–Spain interconnection. Libya is not. Turkey, Ukraine and Moldova, and since
February 2025 the Baltic states, belong to the same synchronous area. This is why the globe in
NABDH Live highlights these countries: they all share one heartbeat.

## References

1. C. Grigoras, "Digital audio recording analysis: the Electric Network Frequency (ENF)
   criterion," *Int. J. Speech, Language and the Law*, vol. 12, no. 1, 2005.
2. Y. Zhang, P. Markham, T. Xia, *et al.*, "Wide-area frequency monitoring network (FNET)
   architecture and applications," *IEEE Trans. Smart Grid*, vol. 1, no. 2, pp. 159–167, 2010.
3. Y. Cui, F. Bai, Y. Liu, *et al.*, "Spatio-temporal characterization of synchrophasor data
   against spoofing attacks in smart grids," *IEEE Trans. Smart Grid*, 2019.
4. Y. Mo and B. Sinopoli, "Secure control against replay attacks," in *Proc. 47th Allerton
   Conf. Communication, Control, and Computing*, 2009, pp. 911–918.
5. B. Satchidanandan and P. R. Kumar, "Dynamic watermarking: active defense of networked
   cyber-physical systems," *Proc. IEEE*, vol. 105, no. 2, 2017.
6. Y. Liu, P. Ning, and M. K. Reiter, "False data injection attacks against state estimation in
   electric power grids," in *Proc. ACM CCS*, 2009.
7. S. McLaughlin, D. Podkuiko, and P. McDaniel, "Energy theft in the advanced metering
   infrastructure," in *Proc. CRITIS*, 2009.
8. P. Jokar, N. Arianpoo, and V. C. M. Leung, "Electricity theft detection in AMI using
   customers' consumption patterns," *IEEE Trans. Smart Grid*, vol. 7, no. 1, 2016.
9. F. T. Liu, K. M. Ting, and Z.-H. Zhou, "Isolation forest," in *Proc. IEEE ICDM*, 2008.
10. B. Schneier and J. Kelsey, "Secure audit logs to support computer forensics," *ACM Trans.
    Information and System Security*, vol. 2, no. 2, 1999.
11. B. McMahan, E. Moore, D. Ramage, S. Hampson, and B. Agüera y Arcas, "Communication-efficient
    learning of deep networks from decentralized data," in *Proc. AISTATS*, 2017.
12. Tunisian Organic Law No. 2004-63 of 27 July 2004 on the protection of personal data.
