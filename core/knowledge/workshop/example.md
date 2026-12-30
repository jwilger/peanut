# Worked workshop: repair counter pickup

A volunteer wants to send a pickup notice for the right lamp, only after the technician clears it. Start with one real-looking case, not a discussion of mail queues.

```text
Nia enters tag R-27 from the paper intake card → Repair recorded
Technician's bench checks the lamp → Safety reading received → Lamp cleared
Notice worker finds R-27 on the pending list → Pickup notice recorded

At the counter                                  At the notice station
Tag on paper card: [R-27]                       Needs notice
Owner's address:   [toni@example.invalid]       R-27  toni@example.invalid
[Record intake]                                 (Cleared by the bench)
```

**Find the missing source.** Two identical lamps are on the bench. The technician's report has a pass/fail reading but no tag. Mark the tag as unknown on the proposed bench card and ask how the technician identifies the lamp. Until answered, don't save a `given` that supplies a guessed tag or a made-up matching event. Here the stakeholder says the technician scans the paper tag along with the reading. Now establish that input and match it to the intake record. The address already comes from that record, so no address lookup or new question is needed.

**Find the two decisions.** Clearing the right lamp does not mean a notice was sent. A new clearance makes that tag pending, with the address from intake. The worker issues a notice command for that pending tag; a failed lamp or an already recorded notice for the tag means do nothing. The view keeps a pending flag for each tag; the worker's list displays only pending tags. Merely reading that list does not send a notice. If the volunteer were just displaying the result of intake, no worker or second command would be needed. Sending failures and simultaneous attempts are not settled here.

Here is a small TEML model of the example. It starts at intake, so the issued paper tag and owner-provided address are explicit inputs. The field names aren't proof of a source: the people and messages above explain the origins.

```yaml
apiVersion: teml.org/v-beta-001
metadata: { name: Repair counter pickup }
actors: [Volunteer]
screens:
  - CounterCard: { actor: Volunteer }
systems: [SafetyBench]
automations: [NoticeWorker]
views:
  - PendingNotices: { Tag: s, Address: s, Pending: bool }
slices:
  - RecordIntake:
      trigger: { screen: CounterCard }
      command:
        RecordIntake: { Tag: s, Address: s }
      events:
        - RepairRecorded: { Tag: s, Address: s }
      specs:
        - name: Record the tag and owner's address from the intake card
          when: { RecordIntake: { Tag: R-27, Address: toni@example.invalid } }
          then:
            - RepairRecorded: { Tag: R-27, Address: toni@example.invalid }
  - RecordBenchReading:
      trigger: { system: SafetyBench }
      command:
        RecordBenchReading: { Tag: s, Passed: bool }
      events:
        - LampCleared: { Tag: s }
        - LampFailed: { Tag: s }
      views: [PendingNotices]
      specs:
        - name: A passing reading clears the matching repair
          given:
            [{ RepairRecorded: { Tag: R-27, Address: toni@example.invalid } }]
          when: { RecordBenchReading: { Tag: R-27, Passed: true } }
          then: [{ LampCleared: { Tag: R-27 } }]
        - name: A failed lamp is not cleared
          given:
            [{ RepairRecorded: { Tag: R-27, Address: toni@example.invalid } }]
          when: { RecordBenchReading: { Tag: R-27, Passed: false } }
          then: [{ LampFailed: { Tag: R-27 } }]
        - name: A passing reading for an unrecorded tag doesn't clear another lamp
          given:
            [{ RepairRecorded: { Tag: R-27, Address: toni@example.invalid } }]
          when: { RecordBenchReading: { Tag: R-28, Passed: true } }
          then: [{ error: UnknownRepairTag }]
  - FindPendingNotices:
      view: PendingNotices
      readBy: [{ automation: NoticeWorker }]
      specs:
        - name: Report the cleared tag with the address from intake
          given:
            - RepairRecorded: { Tag: R-27, Address: toni@example.invalid }
            - LampCleared: { Tag: R-27 }
          then:
            [
              {
                PendingNotices:
                  { Tag: R-27, Address: toni@example.invalid, Pending: true },
              },
            ]
        - name: The tag is no longer pending after a notice is recorded
          given:
            - RepairRecorded: { Tag: R-27, Address: toni@example.invalid }
            - LampCleared: { Tag: R-27 }
            - PickupNoticeRecorded: { Tag: R-27 }
          then:
            [
              {
                PendingNotices:
                  { Tag: R-27, Address: toni@example.invalid, Pending: false },
              },
            ]
  - SendPickupNotice:
      trigger: { automation: NoticeWorker }
      command:
        SendPickupNotice: { Tag: s, Address: s }
      events:
        - PickupNoticeRecorded: { Tag: s }
      views: [PendingNotices]
      specs:
        - name: Issue a notice for a cleared repair that hasn't been notified
          given:
            - RepairRecorded: { Tag: R-27, Address: toni@example.invalid }
            - LampCleared: { Tag: R-27 }
          then:
            [{ SendPickupNotice: { Tag: R-27, Address: toni@example.invalid } }]
        - name: A failing reading makes no notice pending
          given:
            - RepairRecorded: { Tag: R-27, Address: toni@example.invalid }
            - LampFailed: { Tag: R-27 }
          then: []
        - name: No repeat once the notice is recorded
          given:
            - RepairRecorded: { Tag: R-27, Address: toni@example.invalid }
            - LampCleared: { Tag: R-27 }
            - PickupNoticeRecorded: { Tag: R-27 }
          then: []
```

The automation spec is about choosing to issue a command. A delivery test would also need to demonstrate what the command does and when it can truthfully record the notice. The pending view example covers a row, not every possible history; extend it as policy settles. This is a snapshot of a workshop, not an approval record.
