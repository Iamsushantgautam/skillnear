import React, { useState } from 'react';
import { Send } from 'lucide-react';
import { Link } from 'react-router-dom';
import InfoPageLayout from '../../components/InfoPageLayout';
import Dropdown from '../../components/ui/Dropdown';
import { FieldError } from '../../components/ui/FormField';
import { clearFieldError, focusFirstInvalidField } from '../../utils/formErrors';
import { validateEmail, collectErrors } from '../../utils/validationRules';
import toast from 'react-hot-toast';

const CONTACT_FIELD_IDS = {
    first_name: 'contact-first-name',
    last_name: 'contact-last-name',
    email: 'contact-email',
    subject: 'contact-subject',
    message: 'contact-message',
};

const Contact = () => {
    const [loading, setLoading] = useState(false);
    const [firstName, setFirstName] = useState('');
    const [lastName, setLastName] = useState('');
    const [email, setEmail] = useState('');
    const [subject, setSubject] = useState('General Inquiry');
    const [message, setMessage] = useState('');
    const [fieldErrors, setFieldErrors] = useState({});
    const [formError, setFormError] = useState('');
    const formRef = React.useRef();

    const handleSubmit = async (e) => {
        e.preventDefault();
        const nextErrors = collectErrors({
            first_name: firstName.trim().length < 2 ? 'Enter your first name.' : null,
            last_name: lastName.trim().length < 1 ? 'Enter your last name.' : null,
            email: validateEmail(email),
            subject: !subject ? 'Select a subject.' : null,
            message: message.trim().length < 10 ? 'Please enter at least 10 characters.' : null,
        });
        if (Object.keys(nextErrors).length > 0) {
            setFieldErrors(nextErrors);
            setFormError('');
            focusFirstInvalidField(nextErrors, CONTACT_FIELD_IDS);
            return;
        }
        setFieldErrors({});
        setFormError('');
        setLoading(true);

        const formData = new FormData(formRef.current);
        
        try {
            await fetch("https://formsubmit.co/witcet@zohomail.in", {
                method: "POST",
                body: formData,
                mode: 'no-cors'
            });
            toast.success("Message sent! We'll get back to you soon.");
            setFirstName('');
            setLastName('');
            setEmail('');
            setSubject('General Inquiry');
            setMessage('');
            formRef.current?.reset();
        } catch {
            setFormError("Failed to send message. Please check your connection and try again.");
        } finally {
            setLoading(false);
        }
    };

    const faqs = [
        { q: "How do I book a service?", a: "Simply search for a service, select a provider, and click 'Book Now' to start the process." },
        { q: "Is it free to join as a professional?", a: "Yes! Joining SkillNear is free. We only take a small commission on successful bookings." },
        { q: "How can I track my order?", a: "You can track all your active orders in the 'My Orders' section of your dashboard." }
    ];

    return (
      <InfoPageLayout title="Let's Connect" eyebrow="Contact SkillNear"
        intro="We're here to support your journey with SkillNear. Reach out anytime!">
        <div className="sn-info-contact">
          <section>
            <h2 className="sn-info-heading">Send a Message</h2>
            <form ref={formRef} onSubmit={handleSubmit} className="sn-info-form" noValidate>
              {formError && <p className="sn-field-error" role="alert">{formError}</p>}
              <div className="sn-info-grid">
                <label htmlFor="contact-first-name">
                  First Name
                  <input
                    id="contact-first-name"
                    required
                    name="first_name"
                    className={fieldErrors.first_name ? 'is-invalid' : undefined}
                    aria-invalid={Boolean(fieldErrors.first_name)}
                    aria-describedby={fieldErrors.first_name ? 'contact-first-name-err' : undefined}
                    placeholder="First name"
                    value={firstName}
                    onChange={(e) => {
                      setFirstName(e.target.value);
                      setFieldErrors((prev) => clearFieldError(prev, 'first_name'));
                    }}
                  />
                  <FieldError id="contact-first-name-err" error={fieldErrors.first_name} />
                </label>
                <label htmlFor="contact-last-name">
                  Last Name
                  <input
                    id="contact-last-name"
                    required
                    name="last_name"
                    className={fieldErrors.last_name ? 'is-invalid' : undefined}
                    aria-invalid={Boolean(fieldErrors.last_name)}
                    aria-describedby={fieldErrors.last_name ? 'contact-last-name-err' : undefined}
                    placeholder="Last name"
                    value={lastName}
                    onChange={(e) => {
                      setLastName(e.target.value);
                      setFieldErrors((prev) => clearFieldError(prev, 'last_name'));
                    }}
                  />
                  <FieldError id="contact-last-name-err" error={fieldErrors.last_name} />
                </label>
              </div>
              <label htmlFor="contact-email">
                Email Address
                <input
                  id="contact-email"
                  required
                  name="email"
                  type="email"
                  className={fieldErrors.email ? 'is-invalid' : undefined}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'contact-email-err' : undefined}
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setFieldErrors((prev) => clearFieldError(prev, 'email'));
                  }}
                />
                <FieldError id="contact-email-err" error={fieldErrors.email} />
              </label>
              <label htmlFor="contact-subject">
                Subject
                <Dropdown
                  id="contact-subject"
                  name="subject"
                  value={subject}
                  error={fieldErrors.subject}
                  onChange={(val) => {
                    setSubject(val);
                    setFieldErrors((prev) => clearFieldError(prev, 'subject'));
                  }}
                  options={['General Inquiry', 'Technical Support', 'Billing Question', 'Become a Partner']}
                />
              </label>
              <label htmlFor="contact-message">
                Describe your requirement
                <textarea
                  id="contact-message"
                  required
                  name="message"
                  rows={5}
                  className={fieldErrors.message ? 'is-invalid' : undefined}
                  aria-invalid={Boolean(fieldErrors.message)}
                  aria-describedby={fieldErrors.message ? 'contact-message-err' : undefined}
                  placeholder="Type your message here..."
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    setFieldErrors((prev) => clearFieldError(prev, 'message'));
                  }}
                />
                <FieldError id="contact-message-err" error={fieldErrors.message} />
              </label>
              <button type="submit" disabled={loading} className="sn-info-button">{loading ? 'Sending...' : <><Send size={18} /> Send Message</>}</button>
            </form>
          </section>
          <div className="sn-info-contact-details">
            <section>
              <h3>Already have a booking?</h3>
              <p>Open Help &amp; Support to get assistance with your booking.</p>
              <Link to="/account/support" className="sn-info-button sn-info-button--secondary">Help &amp; Support</Link>
            </section>
            <section><h3>Email</h3><a href="mailto:hello@skillnear.com">hello@skillnear.com</a></section>
            <div className="sn-info-faq">
              <h2 className="sn-info-heading">Common Questions</h2>
              {faqs.map(f => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}
            </div>
          </div>
        </div>
      </InfoPageLayout>
    );
};
export default Contact;
