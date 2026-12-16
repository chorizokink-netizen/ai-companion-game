# Cinema v13: sofa support, not a forward perch

The middle seat cushion in the authored Blender room runs from **x = −2.815 m**
to **x = −2.125 m**, depth **690 mm**, and its top is at **0.441 m**. The
pelvis is at the midpoint (**x = −2.470 m**) for both avatars. Blender solves
the thigh-to-trunk angle instead of substituting an Euler angle: sampled
motion spans **104.7–105.4°**, with the trunk tilted backward from vertical.

On the centered pose the original backrest was too far behind the lumbar
surface. The movie set adds fitted, sofa-colored center upholstery connected
to the back of the sofa. Both fitted versions allow about 6–7 mm for clothing
at the closest sampled skin-to-upholstery points. The rolled edge stays behind
the calves; soles meet the floor within about 2 mm. The existing plaid throw
is supported on the lap and the existing bowl follows the two hand contacts.
Cinema handoffs still use the same world-standing position as v12. The
transition endpoints and loop openings are tested on both rigs.

Each mobile session loads **one** sofa compression fit and **one** matching
motion clip, only when selected. The female and male cinema payloads are
205,640 and 205,756 bytes respectively. Superseded cinema binaries are
not shipped in the v13 model bundle. The shared motion and facial pack
is 621,480 bytes; the other 20 actions are unchanged.

`status/review/v13/` contains the normal app cinema views, a side view for
contact verification, and matching five-expression comparison sheets.
