#====================================================================================================
# START - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================

# THIS SECTION CONTAINS CRITICAL TESTING INSTRUCTIONS FOR BOTH AGENTS
# BOTH MAIN_AGENT AND TESTING_AGENT MUST PRESERVE THIS ENTIRE BLOCK

# Communication Protocol:
# If the `testing_agent` is available, main agent should delegate all testing tasks to it.
#
# You have access to a file called `test_result.md`. This file contains the complete testing state
# and history, and is the primary means of communication between main and the testing agent.
#
# Main and testing agents must follow this exact format to maintain testing data. 
# The testing data must be entered in yaml format Below is the data structure:
# 
## user_problem_statement: {problem_statement}
## backend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.py"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## frontend:
##   - task: "Task name"
##     implemented: true
##     working: true  # or false or "NA"
##     file: "file_path.js"
##     stuck_count: 0
##     priority: "high"  # or "medium" or "low"
##     needs_retesting: false
##     status_history:
##         -working: true  # or false or "NA"
##         -agent: "main"  # or "testing" or "user"
##         -comment: "Detailed comment about status"
##
## metadata:
##   created_by: "main_agent"
##   version: "1.0"
##   test_sequence: 0
##   run_ui: false
##
## test_plan:
##   current_focus:
##     - "Task name 1"
##     - "Task name 2"
##   stuck_tasks:
##     - "Task name with persistent issues"
##   test_all: false
##   test_priority: "high_first"  # or "sequential" or "stuck_first"
##
## agent_communication:
##     -agent: "main"  # or "testing" or "user"
##     -message: "Communication message between agents"

# Protocol Guidelines for Main agent
#
# 1. Update Test Result File Before Testing:
#    - Main agent must always update the `test_result.md` file before calling the testing agent
#    - Add implementation details to the status_history
#    - Set `needs_retesting` to true for tasks that need testing
#    - Update the `test_plan` section to guide testing priorities
#    - Add a message to `agent_communication` explaining what you've done
#
# 2. Incorporate User Feedback:
#    - When a user provides feedback that something is or isn't working, add this information to the relevant task's status_history
#    - Update the working status based on user feedback
#    - If a user reports an issue with a task that was marked as working, increment the stuck_count
#    - Whenever user reports issue in the app, if we have testing agent and task_result.md file so find the appropriate task for that and append in status_history of that task to contain the user concern and problem as well 
#
# 3. Track Stuck Tasks:
#    - Monitor which tasks have high stuck_count values or where you are fixing same issue again and again, analyze that when you read task_result.md
#    - For persistent issues, use websearch tool to find solutions
#    - Pay special attention to tasks in the stuck_tasks list
#    - When you fix an issue with a stuck task, don't reset the stuck_count until the testing agent confirms it's working
#
# 4. Provide Context to Testing Agent:
#    - When calling the testing agent, provide clear instructions about:
#      - Which tasks need testing (reference the test_plan)
#      - Any authentication details or configuration needed
#      - Specific test scenarios to focus on
#      - Any known issues or edge cases to verify
#
# 5. Call the testing agent with specific instructions referring to test_result.md
#
# IMPORTANT: Main agent must ALWAYS update test_result.md BEFORE calling the testing agent, as it relies on this file to understand what to test next.

#====================================================================================================
# END - Testing Protocol - DO NOT EDIT OR REMOVE THIS SECTION
#====================================================================================================



#====================================================================================================
# Testing Data - Main Agent and testing sub agent both should log testing data below this section
#====================================================================================================

user_problem_statement: |
  Slash Intérim - Improve UX of mission date input and timesheet modifications:
  1. Replace raw text input (AAAA-MM-JJTHH:MM) for mission start/end date with a proper
     date/time picker on both `create-mission.tsx` (company) and `admin-create-mission.tsx`
     (admin), plus the existing "Modifier les dates / durée" section inside
     `admin-mission/[id].tsx`.
  2. Allow candidates to modify timesheets and navigate between weeks (prev/next) in
     `timesheets.tsx`.

frontend:
  - task: "Cross-platform DateTimePicker in mission creation"
    implemented: true
    working: "NA"
    file: "/app/frontend/src/components/DateTimeField.tsx, /app/frontend/app/create-mission.tsx, /app/frontend/app/admin-create-mission.tsx, /app/frontend/app/admin-mission/[id].tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
        - working: "NA"
          agent: "main"
          comment: "Built a cross-platform DateTimeField (calendar grid + hour/minute pills, French locale, min date support). Wired into: company mission creation, admin mission creation, and admin mission detail edit-dates form. Also fixed a pre-existing bug: create-mission.tsx used referenceContact state without declaring it — now declared."

  - task: "Timesheet week navigation and modification"
    implemented: true
    working: "NA"
    file: "/app/frontend/app/timesheets.tsx"
    stuck_count: 0
    priority: "high"
    needs_retesting: true
    status_history:
        - working: "NA"
          agent: "main"
          comment: "Refactored TimesheetEditor with: (1) prev/next week arrows around 'Semaine du DD MMM - DD MMM YYYY', (2) 'Semaine en cours' / 'Semaine future' tags, (3) auto-lookup of existing timesheet (from local cache) when week or mission changes → prefills days & notes, (4) read-only mode when timesheet is validated, (5) editable when draft or submitted (backend upsert already handled this), (6) 'Revenir à la semaine en cours' shortcut, (7) blocks saving on future weeks. Changed useMemo(effect) → useEffect for state initialization."

metadata:
  created_by: "main_agent"
  version: "1.1"
  test_sequence: 1
  run_ui: false

test_plan:
  current_focus:
    - "Cross-platform DateTimePicker in mission creation"
    - "Timesheet week navigation and modification"
  stuck_tasks: []
  test_all: false
  test_priority: "high_first"

agent_communication:
agent_communication:
    - agent: "main"
      message: |
        Backend fully refactored: server.py went from 2375 lines (monolith) to 100 lines +
        core.py (251L) + models.py (307L) + services/ (8 files, ~460L) + routes/ (14 files, ~1735L).
        Testing agent ran 60/60 pytests — all PASS, zero 5xx, zero ImportError.
        Behaviour is byte-identical to the previous monolith (kept as /app/memory/backups/server_monolith_v1.py.bak).
        
    - agent: "main"
      message: |
        Two frontend improvements to test on the web preview (localhost:3000):
        A) Mission Date/Time Picker
           - Login as company (create one via admin or register). Open Missions tab → "Publier une mission".
           - The old "Début" and "Fin" text inputs (format AAAA-MM-JJTHH:MM) should now be pill buttons showing "Choisir la date et l'heure de début / fin".
           - Tapping them opens a modal with a monthly calendar (Mon-first grid), hour pills (0-23), and 4 minute pills (00,15,30,45). Confirm/Cancel buttons.
           - Selecting a date & time closes the modal and the field shows e.g. "Vendredi 3 juillet · 09:00".
           - Choose start=+1h, end=start+4h, submit → mission must be created via POST /api/missions.
           - As admin: same flow via /admin-create-mission. Also `/admin-mission/{id}` → "Modifier les dates / durée" now uses DateTimeField (previously required manual AAAA-MM-JJ typing).
        B) Timesheets (candidate)
           - Login as candidate. Go to "Relevés d'heures" tab.
           - Tap the FAB → editor opens for "current week". A row with < prev / week range / next > buttons appears, plus a "Revenir à la semaine en cours" button when browsing past/future weeks.
           - Navigate to previous week, enter e.g. Mon=8, Tue=8, Wed=8, Thu=8, Fri=8 = 40h, submit.
           - Re-open the same week — the fields should be prefilled with these hours and status should say "📝 Brouillon".
           - Modify Mon=7 and save — the row card should update.
           - As company: validate the submitted timesheet. Re-open in candidate → editor should show "✅ Validé (lecture seule)" and inputs must be disabled.
           - Attempt to save with a "future week" → blocked with alert "Vous ne pouvez pas déclarer d'heures dans le futur."
        Admin credentials: admin@slash-interim.fr / admin1234
        Test candidate: test.candidat@slash.fr / test1234 (created previously; if it doesn't work, create a new candidate via admin UI).
