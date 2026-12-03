from google import genai
import os
import json
from ..services.performance import compute_rpms_score


def generate_performance_summary(scores, attendance_data=None):
    """
    Generates an AI-powered performance summary using Gemini API.
    """
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        weighted = compute_rpms_score(
            scores.get('punctuality_score'),
            scores.get('quality_score'),
            scores.get('behavior_score'),
        )
        if weighted is None:
            return "Performance evaluation recorded. Pending numerical ratings."
        if weighted >= 4.5:
            return "Outstanding performance across all metrics."
        if weighted >= 3.5:
            return "Very satisfactory performance. Meets standard requirements."
        if weighted >= 2.5:
            return "Satisfactory performance. Meets standard requirements."
        return "Needs improvement in certain areas."

    try:
        client = genai.Client(api_key=api_key)
        prompt = f"Provide a brief, professional performance evaluation summary (1-2 sentences) for an employee with these scores: {json.dumps(scores)}. Attendance context: {attendance_data or 'Not provided'}. Focus on strengths and potential."
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt
        )
        return response.text.strip()
    except Exception as e:
        print(f"Gemini Error (Performance): {e}")
        return "Standard performance evaluation based on scoring criteria. Meets division expectations for the current period."
