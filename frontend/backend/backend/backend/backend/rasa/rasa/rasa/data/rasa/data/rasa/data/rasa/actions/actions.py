from typing import Any, Dict, List, Text
from rasa_sdk import Action, Tracker
from rasa_sdk.executor import CollectingDispatcher
import re

class ActionVaccineCheck(Action):
    def name(self) -> Text:
        return "action_vaccine_check"

    def run(self, dispatcher: CollectingDispatcher,
            tracker: Tracker, domain: Dict[Text, Any]) -> List[Dict[Text, Any]]:
        # Expect DOB in message if provided; otherwise ask format.
        last = tracker.latest_message.get("text","")
        m = re.search(r"(\d{4}-\d{2}-\d{2})", last)
        if m:
            dob = m.group(1)
            # Send a special directive to backend to compute with FHIR mock
            dispatcher.utter_message(text=f"VACCINE_CHECK:{dob}")
        else:
            dispatcher.utter_message(text="Please send DOB as YYYY-MM-DD for vaccine schedule.")
        return []

class ActionEscalate(Action):
    def name(self) -> Text:
        return "action_escalate"

    def run(self, dispatcher: CollectingDispatcher,
            tracker: Tracker, domain: Dict[Text, Any]) -> List[Dict[Text, Any]]:
        # Try to extract 6-digit PIN from user text
        last = tracker.latest_message.get("text","")
        m = re.search(r"\b(\d{6})\b", last)
        if m:
            dispatcher.utter_message(text=f"ESCALATE:{m.group(1)}")
        else:
            dispatcher.utter_message(text="Please send your 6-digit pincode to connect you.")
        return []
