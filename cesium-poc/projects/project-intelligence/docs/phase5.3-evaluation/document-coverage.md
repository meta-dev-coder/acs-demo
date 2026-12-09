# Document coverage — riverside-vtt

Generated 2026-12-08T10:44:05.717Z from the live data. 72 ACC documents; 17 have searchable text.

| State | Documents |
|---|---|
| processed, no passages | 10 |
| searchable | 17 |
| excluded | 34 |
| model | 7 |
| not read | 4 |

**Could additional documents be processed with the existing engines?**

- 0_MEP_standardization_2024.pdf — yes — run the existing knowledge AI extraction (needs model credit), or index its parsed paragraphs as passages (small change)
- Materials_Office_Concrete_BuildingPermit.xlsx — yes — index its parsed rows / paragraphs as passages (small change, no new engine)
- Office_concrete_HVAC_Materials by systems_20240611.pdf — yes — the existing parser supports this format; process it in Knowledge (or Requirements / Equipment if it is one)
- Office_concrete_Ventilation_Network components_20240611.pdf — yes — the existing parser supports this format; process it in Knowledge (or Requirements / Equipment if it is one)
- Office_concrete_Domestic Water_Network components_20240611.pdf — yes — the existing parser supports this format; process it in Knowledge (or Requirements / Equipment if it is one)
- STRUC_NordicLCA_Office_Concrete_BuildingPermit.zip — yes if unpacked (its files would then be classified like any other)

| Document | Kind | Folder | CDE | State | Why | Can it be processed? |
|---|---|---|---|---|---|---|
| Original_01_Construction_Schedule.csv | Schedule | 00 - Project Standards | STANDARDS | processed, no passages | Historical reference register (not current governance): read, but its rows are superseded by the reconciled register (records), so no excerpts are kept | not useful: its current content is in the reconciled register records |
| Original_02_MIDP.csv | Spreadsheet | 00 - Project Standards | STANDARDS | searchable | text extracted by knowledge extraction | — |
| Original_03_Document_Review_Register.csv | Spreadsheet | 00 - Project Standards | STANDARDS | processed, no passages | Historical reference register (not current governance): read, but its rows are superseded by the reconciled register (records), so no excerpts are kept | not useful: its current content is in the reconciled register records |
| Original_04_Coordination_Issue_Register.csv | Spreadsheet | 00 - Project Standards | STANDARDS | processed, no passages | Historical reference register (not current governance): read, but its rows are superseded by the reconciled register (records), so no excerpts are kept | not useful: its current content is in the reconciled register records |
| Original_05_Procurement_Register.csv | Spreadsheet | 00 - Project Standards | STANDARDS | processed, no passages | Historical reference register (not current governance): read, but its rows are superseded by the reconciled register (records), so no excerpts are kept | not useful: its current content is in the reconciled register records |
| Original_06_Design_Input_Register.csv | Spreadsheet | 00 - Project Standards | STANDARDS | processed, no passages | Historical reference register (not current governance): read, but its rows are superseded by the reconciled register (records), so no excerpts are kept | not useful: its current content is in the reconciled register records |
| Original_07_Model_Audit_Register.csv | Spreadsheet | 00 - Project Standards | STANDARDS | processed, no passages | Historical reference register (not current governance): read, but its rows are superseded by the reconciled register (records), so no excerpts are kept | not useful: its current content is in the reconciled register records |
| Original_08_Modelling_Task_Register.csv | Spreadsheet | 00 - Project Standards | STANDARDS | processed, no passages | Historical reference register (not current governance): read, but its rows are superseded by the reconciled register (records), so no excerpts are kept | not useful: its current content is in the reconciled register records |
| Original_09_Activity_Prerequisite_Mapping.csv | Spreadsheet | 00 - Project Standards | STANDARDS | processed, no passages | Historical reference register (not current governance): read, but its rows are superseded by the reconciled register (records), so no excerpts are kept | not useful: its current content is in the reconciled register records |
| README.txt | Placeholder note | 00 - Project Standards | STANDARDS | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| RIV-Communication-Matrix.csv | Spreadsheet | 00 - Project Standards | STANDARDS | searchable | text extracted by knowledge extraction | — |
| RIV-Contact-Directory.csv | Spreadsheet | 00 - Project Standards | STANDARDS | searchable | text extracted by knowledge extraction | — |
| RIV-Design-Interface-Matrix.csv | Spreadsheet | 00 - Project Standards | STANDARDS | searchable | text extracted by knowledge extraction | — |
| RIV-RFI-Register.csv | Spreadsheet | 00 - Project Standards | STANDARDS | searchable | text extracted by knowledge extraction | — |
| RIV-Responsibility-Matrix.csv | Spreadsheet | 00 - Project Standards | STANDARDS | searchable | text extracted by knowledge extraction | — |
| Riverside_Project_Governance_P01.docx | Document | 00 - Project Standards | STANDARDS | searchable | text extracted by knowledge extraction | — |
| TIDP-Architecture.csv | Spreadsheet | 00 - Project Standards | STANDARDS | searchable | text extracted by knowledge extraction | — |
| TIDP-Electrical.csv | Spreadsheet | 00 - Project Standards | STANDARDS | searchable | text extracted by knowledge extraction | — |
| TIDP-Fire_Protection.csv | Spreadsheet | 00 - Project Standards | STANDARDS | searchable | text extracted by knowledge extraction | — |
| TIDP-HVAC.csv | Spreadsheet | 00 - Project Standards | STANDARDS | searchable | text extracted by knowledge extraction | — |
| TIDP-Plumbing.csv | Spreadsheet | 00 - Project Standards | STANDARDS | searchable | text extracted by knowledge extraction | — |
| README.txt | Placeholder note | 04 - Archive | ARCHIVE | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | BIM Execution Plan | STANDARDS | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Information Requirements | STANDARDS | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | MIDP and TIDP | STANDARDS | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| 0_MEP_standardization_2024.pdf | Document | Model Quality Requirements | STANDARDS | processed, no passages | Governance document: prose only, waiting for AI extraction: the knowledge engine read it but stored no row/paragraph excerpts (prose waits for AI extraction) | yes — run the existing knowledge AI extraction (needs model credit), or index its parsed paragraphs as passages (small change) |
| README.txt | Placeholder note | Model Quality Requirements | STANDARDS | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Naming Conventions | STANDARDS | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| ARK_NordicLCA_Office_Concrete_BuildingPermit.rvt | Native model | Architecture | WIP | model | a model: converted to geometry and IFC properties (searchable through model queries, not as text) | no (by design) |
| ARK_NordicLCA_Office_Concrete_BuildingPermit_Revit.ifc | IFC model | Architecture | WIP | model | a model: converted to geometry and IFC properties (searchable through model queries, not as text) | no (by design) |
| BIM_Specification_ARK_NordicLCA_Office_Concrete_BuildingPermit.pdf | Specification | Architecture | WIP | searchable | text extracted by reconciled source text (VTT dataset) | — |
| Materials_Office_Concrete_BuildingPermit.xlsx | Material information | Architecture | WIP | processed, no passages | No governance content recognised: read by the knowledge engine, which keeps only governance facts | yes — index its parsed rows / paragraphs as passages (small change, no new engine) |
| README.txt | Placeholder note | Architecture | WIP | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| ELE_NordicLCA_Office_Concrete_BuildingPermit.ifc | IFC model | Electrical | WIP | model | a model: converted to geometry and IFC properties (searchable through model queries, not as text) | no (by design) |
| ELE_NordicLCA_Office_Concrete_BuildingPermit.rvt | Native model | Electrical | WIP | model | a model: converted to geometry and IFC properties (searchable through model queries, not as text) | no (by design) |
| ELE_NordicLCA_Office_Concrete_BuildingPermit_BIM_Specification.pdf | Specification | Electrical | WIP | searchable | text extracted by reconciled source text (VTT dataset) | — |
| README.txt | Placeholder note | Electrical | WIP | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Fire Protection | WIP | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| HVAC_NordicLCA_Office_Concrete_BuildingPermit.ifc | IFC model | HVAC | WIP | model | a model: converted to geometry and IFC properties (searchable through model queries, not as text) | no (by design) |
| HVAC_NordicLCA_Office_Concrete_BuildingPermit.rvt | Native model | HVAC | WIP | model | a model: converted to geometry and IFC properties (searchable through model queries, not as text) | no (by design) |
| HVAC_NordicLCA_Office_Concrete_BuildingPermit_BIM_Specification.pdf | Specification | HVAC | WIP | searchable | text extracted by reconciled source text (VTT dataset) | — |
| Office_concrete_HVAC_Device Schedule_20240611.pdf | Schedule | HVAC | WIP | searchable | text extracted by reconciled source text (VTT dataset) | — |
| Office_concrete_HVAC_Materials by systems_20240611.pdf | Material information | HVAC | WIP | not read | classified Engineering document (not read for governance) (PDFs in other folders (engineering)), not processed yet | yes — the existing parser supports this format; process it in Knowledge (or Requirements / Equipment if it is one) |
| Office_concrete_Ventilation_Network components_20240611.pdf | Document | HVAC | WIP | not read | classified Engineering document (not read for governance) (PDFs in other folders (engineering)), not processed yet | yes — the existing parser supports this format; process it in Knowledge (or Requirements / Equipment if it is one) |
| README.txt | Placeholder note | HVAC | WIP | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| Office_concrete_Domestic Water_Network components_20240611.pdf | Document | Plumbing | WIP | not read | classified Engineering document (not read for governance) (PDFs in other folders (engineering)), not processed yet | yes — the existing parser supports this format; process it in Knowledge (or Requirements / Equipment if it is one) |
| README.txt | Placeholder note | Plumbing | WIP | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| BIM_Specification_STRUC_NordicLCA_Office_Concrete_BuildingPermit.pdf | Specification | Structural | WIP | searchable | text extracted by reconciled source text (VTT dataset) | — |
| README.txt | Placeholder note | Structural | WIP | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| STRUC_NordicLCA_Office_Concrete_BuildingPermit.ifc | IFC model | Structural | WIP | model | a model: converted to geometry and IFC properties (searchable through model queries, not as text) | no (by design) |
| STRUC_NordicLCA_Office_Concrete_BuildingPermit.zip | Archive | Structural | WIP | not read | archive: not unpacked by any engine | yes if unpacked (its files would then be classified like any other) |
| README.txt | Placeholder note | Architecture | SHARED | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Electrical | SHARED | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Fire Protection | SHARED | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | HVAC | SHARED | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Plumbing | SHARED | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Structural | SHARED | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Architecture | PUBLISHED | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Electrical | PUBLISHED | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Fire Protection | PUBLISHED | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | HVAC | PUBLISHED | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Plumbing | PUBLISHED | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Structural | PUBLISHED | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Construction Schedule |  | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Procurement Register |  | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Responsibility Matrix |  | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Clash Reports |  | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Coordination Decisions |  | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Model Audit Reports |  | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | Verification Evidence |  | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | BIM Coordination Reports |  | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |
| README.txt | Placeholder note | VDC Readiness Reports |  | excluded | classification rule "README and placeholder notes" (Ignored) | no (placeholder / README) |